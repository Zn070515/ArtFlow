# Workflow Automation 设计

- **Status**: proposed
- **Date**: 2026-12-04
- **Scope**: 基于现有 outbox 与命令路径的事件驱动自动化；不做任意代码、图形化编排或第二套业务系统
- **相关**: [Organization Foundation](2026-12-04-organization-foundation-design.md)、[ADR-0058](../../architecture/adr/0058-organization-tenancy.md)、[GOAL](../../../GOAL.md)

## 0. 结论

1. **自动化是现有领域的消费者，不是新的领域。** 触发来自 outbox 事件，动作调用
   已有命令；工作流不直接写业务表。
2. **W1 只做内置的确定性规则；W2 才开放给组织者自定义。** W1 先证明事件消费、
   权限、幂等和恢复；W2 再引入编译器、Release 与条件编辑器。
3. **定义必须编译并发布为不可变版本。** 运行中的执行固定在其 release；新事件
   使用当前 active release；修正规则发新版本，不原地修改。
4. **至少一次投递、恰好一次效果。** 事件身份是
   `(organization_id, definition_id, event_id)`；第一次受理时原子地固定
   `release_version`，重试固定到该版本；重放历史事件必须走显式、可审计的
   Replay 操作。
5. **独立 Inbox，不复用投影的 `published_at`。** Workflow 有自己的受理记录与
   订阅偏移；投影 Relay 与 Workflow Consumer 的进度互不干扰。
6. **失败是常态。** 重试、死信、补偿和人工处理都是一等公民；补偿本身也是新
   业务动作，必须可重试、可审计。
7. **不做通用图形编排、跨组织动作或任意脚本。**

## 1. 目标与非目标

### 目标

- 把已存在的 Capability 连成可配置的自动化：报名通过 → 材料任务；名单定稿 →
  签到准备；活动关闭 → 归档草稿。
- 每次触发都有可查询的运行记录、动作结果和审计。
- 规则可以停用、重试、补偿；失败不会静默丢失。
- 与 test / rehearsal / formal 模式隔离，默认只对 formal 生效。

### 非目标

- 不做 BPMN 或可视化节点编辑器。
- 不支持任意脚本、任意 HTTP 调用或直接 SQL。
- 不做跨组织工作流。
- 不在第一版做长等待、人工审批节点或定时触发器；这些留给后续版本。

## 2. 领域模型

```text
workflow_definition
  id, organization_id, key, status('draft'|'active'|'disabled')
  active_release_version

workflow_release
  id, definition_id, version, content_hash, compiled jsonb, released_at
  -- 不可变

workflow_run
  id, organization_id, definition_id, release_version
  trigger_event_id, trigger_type, mode
  status('pending'|'running'|'succeeded'|'failed'|'compensated'|'dead')
  attempts, started_at, finished_at, last_error

workflow_step
  id, run_id, step_index, action_key, command_id
  status('pending'|'succeeded'|'failed'|'skipped')
  result jsonb, error text, attempts

workflow_inbox
  organization_id, definition_id, event_id
  release_version, accepted_at
  primary key (organization_id, definition_id, event_id)

workflow_subscription
  organization_id, consumer_key, last_outbox_id, updated_at
  -- 独立于 outbox.published_at 的消费进度
```

- 一个 release 是 `{ trigger, conditions, actions, compensation }` 的编译结果。
- `actions` 只引用已注册的命令类型与参数映射；编译期校验命令是否存在、参数是否
  能由事件 payload 与只读查询填充。
- `compensation` 是可选的反向动作列表，按逆序执行。

## 3. 执行模型

### 3.1 触发与独立 Inbox

现有 `outbox-relay.ts` 用 `published_at IS NULL` 领取事件，成功后 `markPublished`;
这个状态属于投影 Relay，**不能同时代表 Workflow 已处理**。Workflow 使用自己的
订阅进度：

1. 每个 consumer 维护 `workflow_subscription.last_outbox_id`，按 id 顺序扫描已
   提交事件；不修改 `published_at`。
2. 受理时在一个事务里写 `workflow_inbox` 与 `workflow_run`：
   - 幂等键 `(organization_id, definition_id, event_id)`；
   - 首次受理原子地固定 `release_version` 与 `trigger_mode`；
   - 重复投递命中已有 inbox/run，不再创建第二个 run。
3. 事务提交后异步执行动作；崩溃后从 `workflow_subscription` 与未完成 run 恢复。
4. 显式 Replay 是独立命令：选择历史事件、指定 release，写审计；它不受普通
   幂等键自动放行，但同样只创建一个 run。

触发事件不进入 HTTP 请求；自动化永远在触发事务提交之后异步执行。

### 3.2 条件

- 条件是对事件 payload 与少量只读投影的声明式判断（等于、存在、计数阈值）。
- 条件求值失败（读模型不可用）视为无法判定：不执行动作，run 标记 failed，
  可重试。

### 3.3 动作

- 每个动作通过 `executeCommand` 调用已有命令；actor 是工作流系统身份，权限在
  release 中显式声明并冻结。
- `commandId = derive(runId, stepIndex, actionKey)`；重试与崩溃恢复不会重复产生
  fact。
- 动作之间不共享事务；每一步提交后写 `workflow_step`。
- 动作失败：按配置重试；超过上限进入 dead，等待人工重试或补偿。

### 3.4 补偿

- 补偿只在业务拒绝或显式回滚时触发，不对瞬时消息失败做补偿。
- 补偿按已成功的 step 逆序执行，每个补偿动作同样走命令路径并记录 step。
- 补偿失败进入 dead；必须能在 UI 里看到并人工处理，不能假装成功。

### 3.5 递归与风暴保护

- 工作流动作产生的新事件默认**不触发同一 definition**；需要显式声明
  `allow_self_trigger` 才允许。
- 全局因果深度上限（例如 8）与每组织每分钟触发上限；超限写入 run 记录并拒绝。
- 同一 `(definition, aggregate)` 的并发 run 默认串行化；冲突时进入 pending。

## 4. 版本与模式

- 定义草稿 → 编译（诊断 ERROR/WARNING）→ 发布 release。
- 运行中的 run 固定 `release_version`；发布新版本不改变在途 run。
- 新事件使用 definition 的 active release；disabled definition 不再产生新 run。
- **事件不一定携带 `mode`**：受理时按以下顺序确定 `trigger_mode` 并写入 run：
  1. 事件 payload 的 `mode`（如果存在）；
  2. 事件所属 execution session 的 mode；
  3. 活动当前没有显式模式时按 `formal`。
  规则必须在 release 中声明接受哪些 mode；默认只接受 `formal`。
- `test` 模式提供 dry-run：记录“将执行什么”，不提交动作。
- 组织归档后，其 definition 自动 disabled；在途 run 允许完成或补偿。

## 5. 权限与审计

- 系统 actor 的权限在 release 中显式列出，编译期与命令注册表校验；不能使用 `*`。
- 每次动作的审计包含：`workflowRunId`、`definitionId`、`releaseVersion`、
  `triggerEventId`、`stepIndex`。
- 组织成员可以查看本组织的 run 历史；只有 `admin/owner` 可以停用、重试或补偿。

## 6. W1 内置规则（Event → Condition → Command）

先做**已有事件 + 已有命令**的确定性规则，不发明接口：

| 规则 | 触发事件（已存在） | 条件 | 动作命令（已存在） | 备注 |
| --- | --- | --- | --- | --- |
| 激活后同步任务 | `ActivityActivated` | 活动启用 tasks | `tasks.sync` | 目前激活不会自动同步 |
| 名单定稿建签到点 | `RosterFinalized` | 活动启用 attendance | `attendance.point.create` | 使用 release 定义的默认签到点 |
| 关闭后归档 | `ActivityClosed` | 活动启用 archive 且闭包检查通过 | `archive.activity.archive` | 检查失败则 run failed，不假装归档 |

被否掉的两个候选：

- `RegistrationApproved` **不存在**；真实事件是 `RegistrationReviewed`，审批结果
  在 `payload.status`。
- 材料检查在报名创建时已按问卷文件槽生成，不需要“审核通过再建材料任务”；
  `tasks.sync` 只同步已发布 Definition 的任务模板，不能创建临时任务。
- “归档草稿”没有对应命令；`archive.activity.archive` 是正式归档，必须先满足
  运行会话关闭、结果已发布、回合锁定等闭包条件。

每条 W1 规则都必须有：重复事件、动作失败、前置条件不满足、补偿/人工处理的
故障用例。W2 再开放组织者自定义条件与动作。

## 7. Test architecture（测试架构）

- **Contracts / capabilities**：新增 workflow 生命周期契约（draft → active →
  disabled；release 不可变；run 状态机）；动作复用现有命令契约，不复制。
- **Consumers / read models**：run/step 读模型、Ops 自动化面板、审计、组织隔离；
  `graph:check` 新增消费边必须可发现。
- **Lifecycle / terminal guards**：run 的 succeeded/failed/dead/compensated 终态；
  dead 可重试；disabled definition 不产生新 run；在途 run 走完固定 release。
- **Mode isolation**：formal 执行；test dry-run 不写 fact；rehearsal 默认不触发。
- **Adapters**：新增 workflow adapter，构造定义/触发/读取 run；动作走真实命令路径
  与真实 PostgreSQL，不 mock repository。
- **独立消费进度**：投影 Relay 已 `markPublished` 的事件仍必须被 Workflow 受理；
  Workflow 失败不得回退或修改投影的 `published_at`；崩溃后从 subscription 恢复。
- **跨版本幂等**：同一事件在 V1 受理后升级到 V2，再扫描不得创建第二个 run；
  显式 Replay 才能重新执行。
- **Fault / recovery**：动作失败后重试；重复事件只产生一个 run；并发 run 串行；
  补偿失败进入 dead；递归深度上限；读模型不可用时不动作。
- **Why existing tests are insufficient**：现有测试覆盖单命令生命周期，不覆盖
  “事件触发 → 多步动作 → 补偿”的跨能力链，也没有独立 inbox、重复投递与在途
  版本切换。
- **Anti-bloat**：一个 workflow 引擎 + 一个 adapter；不为每条规则复制模板；不把
  动作包装成第二套命令。
- **Gates**：`pnpm run check`、`pnpm run test`、`graph:check`、
  `uv run pytest tests/gates -q`、Workflow E2E（三条规则 + 失败重试）。

## 8. 待确认

- 第一版是否需要补偿 UI，还是只提供 dead 列表与人工重试？
- 触发是否允许 `test` 模式 dry-run 作为默认演练方式？
- 工作流系统 actor 是否需要独立的账号/密钥，还是使用部署级 service identity？
- 定时触发（例如“截止前 24 小时提醒”）是否进入 v1，还是留给 v2？
