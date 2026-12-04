# Organization + Workflow 下一阶段计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 ArtFlow 从“单场活动的工具”推进到“组织长期使用的运营平台”，再用工作流把已有 Capability 连成自动化，同时继续深化 Competition / Live 的核心优势。

**Architecture:** Organization 作为租户根，活动必须归属组织；权限分为组织角色与活动 capability 两层。Workflow 是 outbox 的消费者，通过不可变 release 定义触发、条件、动作与补偿，所有动作走现有命令路径。

**Tech Stack:** TypeScript、Fastify/Kysely、PostgreSQL、React 19、TanStack Query/Router、Vitest、Playwright。

**Specs:**
- [Organization Foundation](../specs/2026-12-04-organization-foundation-design.md)
- [Workflow Automation](../specs/2026-12-04-workflow-automation-design.md)
- [ADR-0058](../../architecture/adr/0058-organization-tenancy.md)

---

## Test architecture

- **Contracts / capabilities**：组织生命周期与成员角色；workflow 定义/ release /
  run 状态机；动作复用现有命令契约。
- **Consumers / read models**：活动列表、analytics 批量读、risk board、导出、
  归档、realtime topic、公开读模型、Ops 自动化面板。
- **Lifecycle / terminal guards**：最后一个 owner 不能降级；组织归档后禁止新活动
  与新成员；run 终态与 dead 重试；disabled definition 停止新 run。
- **Mode isolation**：组织边界与 test/rehearsal/formal 正交；workflow 默认 formal，
  test dry-run 不写 fact。
- **Adapters**：复用现有 route/DB harness；新增 workflow adapter；跨组织 A/B
  场景走真实 PostgreSQL。
- **Fault / recovery**：缺组织上下文 fail closed；动作失败重试/死信/补偿；
  重复事件只产生一个 run；递归上限；读模型不可用不动作。
- **Why existing tests are insufficient**：当前测试都在全局单租户数据上，且只覆盖
  单命令生命周期，不覆盖事件 → 多步动作 → 补偿。
- **Anti-bloat**：一个组织边界、一个 workflow 引擎；不复制权限、事件或读模型。
- **Gates**：`pnpm run check`、`pnpm run test`、`schema:check`、`graph:check`、
  `uv run pytest tests/gates -q`、相关 Web E2E。

---

## M0 Design Closure（必须先完成）

在写任何 schema 或 runtime 代码前，先把以下契约收口；每项都要更新对应文档并
通过评审。

- [ ] **五类主体授权矩阵**：主办方成员、参赛者、评委、观众/投票人、公开访客；
  参赛者不可管理组织，评委只能访问指派活动，观众只能使用有效凭证。
- [ ] **Scoped Grant 模型**：EffectivePermission =
  Membership ∩ OrgRoleGrant ∩ ScopedGrant ∩ ActivityCapability；账号全局权限
  不再直接决定组织内权限。
- [ ] **默认组织迁移清单**：只纳入明确授权的主办方账号；普通参赛者不获得成员
  或管理角色；无法判定的账号进入人工清单。
- [ ] **滚动升级方案**：Expand → Migrate → Contract + 回滚矩阵；混合版本验证。
- [ ] **Workflow 独立 Inbox**：不复用 `outbox.published_at`；受理记录与 run
  在同一事务；崩溃可恢复。
- [ ] **Workflow 幂等键**：`(organization_id, definition_id, event_id)`；首次受理
  固定 release；显式 Replay 才能重跑。
- [ ] **Event → Condition → Command 对照表**：每条 W1 规则使用已存在事件、字段、
  命令与权限；不存在的事件/命令不允许由 Agent 临时发明。
- [ ] **前端缓存隔离**：组织 ID 进入所有组织相关 Query Key；切换时取消在途请求
  并清理旧缓存。
- [ ] **性能证据补强**：补充 P50/P95 帧时间、长任务、JS Heap、6× CPU 节流与
  真实规模抽样；修正“无泄漏”表述。

**Exit:** 以上文档修订完成并通过一次设计评审，才允许开始 M1 编码。

---

## M1 Organization Foundation

### Task 1: 隔离用例先红

**Files:**
- Test: `plus/packages/runtime/test/organization-isolation.test.ts`
- Test: `plus/apps/api/test/organization-routes.test.ts`

- [ ] 创建 A/B 两个组织与成员，断言 A 的成员读不到、写不到、导不出 B 的活动。
- [ ] 断言缺失组织上下文时返回 FORBIDDEN，而不是默认放行。
- [ ] 断言最后一个 owner 不能降级。
- [ ] **负例**：只报名过的参赛者账号不能管理组织、成员或其他活动；评委只能访问
  被指派活动；持票观众只能投票。
- [ ] 断言账号在 A 有 `competition.manage`、在 B 只是普通成员时，B 内不能获得
  赛事操作能力。

**Proof:** 这些用例在实现前必须失败，且失败原因是“组织边界与授权模型不存在”。

### Task 2: 表与 Expand → Migrate → Contract

**Files:**
- Create: `plus/packages/db/src/migrations/00xx_organization_foundation.ts`
- Modify: `plus/packages/db/src/migrations.ts`
- Regenerate: `schema.snapshot.json`、`src/types.ts`

- [ ] Expand：`organization`、`organization_member`、`scoped_grant`；
  `activity.organization_id` 可空；旧版本仍可写。
- [ ] Migrate：创建默认组织；只导入明确授权的主办方账号；回填活动归属；
  为成员生成最小 scoped grant；普通参赛者保持参与者身份。
- [ ] Verify：旧 API + 新 schema、新 API + 旧会话、混合副本、导出、归档、
  实时、跨组织。
- [ ] Contract：收紧 `NOT NULL`；删除无组织兼容路径；新活动必须带组织。
- [ ] 回滚矩阵演练：Expand 后、Migrate 中、Contract 前、Contract 后。

### Task 3: 命令与读模型接入边界

**Files:**
- Modify: `plus/packages/runtime/src/deps.ts`（ActorContext / organizationId / principal）
- Modify: `plus/packages/runtime/src/command.ts` 或调用层
- Modify: `plus/packages/db/src/activity-repository.ts`
- Modify: `plus/packages/runtime/src/analytics-service.ts`
- Modify: `plus/packages/runtime/src/operations-risk-service.ts`
- Modify: `plus/packages/realtime` topic authorize
- Modify: 导出/归档服务

- [ ] 主办方命令校验 Membership ∩ OrgRoleGrant ∩ ScopedGrant ∩ ActivityCapability。
- [ ] 参赛者/评委/观众路径改为 participation / assignment / ticket / grant 检查，
  不检查组织成员。
- [ ] 活动列表与分析按组织过滤；跨组织批量请求拒绝。
- [ ] 实时 topic 与导出/归档带组织边界。

### Task 4: 组织 API 与最小 UI

**Files:**
- Create: `plus/apps/api/src/routes/organizations.ts`
- Modify: `plus/apps/api/src/app.ts`
- Create: `plus/apps/web/src/api/organizations.ts`
- Modify: `plus/apps/web/src/components/shell/ConsoleShell.tsx`（组织切换）
- Modify: `plus/apps/web/src/routes/studioNew.tsx`（选择组织）

- [ ] 组织 CRUD、成员列表/邀请/角色变更。
- [ ] Console 切换组织后取消在途请求、清理旧缓存，再刷新活动上下文。
- [ ] 所有组织相关 Query Key 包含 `organizationId`；多标签页与前进后退验证。
- [ ] 公开页不暴露成员与内部统计。

### Task 5: 全量回归

- [ ] `pnpm run test`、`schema:check`、`graph:check`、结构门禁、Web E2E。
- [ ] 迁移演练：空库、既有库、回滚边界。

---

## M2 Workflow Automation

### W1 内置确定性自动化（先交付）

#### Task 6: workflow 契约与状态机用例先红

- [ ] 定义 draft → active → disabled；release 不可变；run 终态。
- [ ] 重复事件只产生一个 run；动作失败可重试；dead 可人工重试。
- [ ] 投影 Relay 已 `markPublished` 的事件仍被 Workflow 受理；两者互不干扰。
- [ ] 同一事件在 V1 受理后升级到 V2，不产生第二个 run；显式 Replay 才能重跑。

#### Task 7: 表、独立 Inbox 与编译器

- [ ] `workflow_definition`、`workflow_release`、`workflow_run`、
  `workflow_step`、`workflow_inbox`、`workflow_subscription`。
- [ ] 编译期校验 trigger 类型、条件字段、动作命令与权限声明。

#### Task 8: 执行器

- [ ] 独立 subscription 扫描；受理与 run 创建同事务。
- [ ] 动作走 `executeCommand`，`commandId` 由 run/step 派生。
- [ ] 重试、死信、补偿、递归深度与速率上限。

#### Task 9: 三条内置规则与 Ops 面板

- [ ] `ActivityActivated` → `tasks.sync`（任务能力）。
- [ ] `RosterFinalized` → `attendance.point.create`（签到能力）。
- [ ] `ActivityClosed` → `archive.activity.archive`（归档能力，闭包检查失败则
  run failed，不假装归档）。
- [ ] Ops 显示 run 历史、失败原因、重试/补偿入口。

### W2 组织者自定义（后交付）

- [ ] 条件编辑器与动作目录；
- [ ] 组织级规则模板与版本发布；
- [ ] 运行配额、递归上限与审计报表。
- [ ] Ops 显示 run 历史、失败原因、重试/补偿入口。

### Task 10: 故障与恢复验收

- [ ] 动作失败、重复投递、并发 run、补偿失败、递归上限、读模型不可用。
- [ ] 崩溃恢复：已受理未执行、执行中崩溃、投影已发布但 Workflow 未受理。
- [ ] 版本切换：在途 run 固定 release；新事件用新 release；显式 Replay 审计。
- [ ] 每条故障都断言执行中的行为与恢复后的最终状态。

---

## 并行深化：Competition / Live

只选一个方向，不同时铺开：

- [ ] 复杂赛制（多阶段 / 循环 / 淘汰组合）与规则模拟；
- [ ] 评审质量（分歧检测、复核、争议处理）；
- [ ] Live 指挥的降级与恢复演练。

选择标准：能形成 ArtFlow 的差异化能力，而不是复制成熟平台的通用功能。

---

## 衡量指标

| 指标 | 目标 |
| --- | --- |
| 组织留存 | 同一组织在活动结束后仍继续使用 |
| 自动化覆盖 | 至少 3 条真实规则在生产启用 |
| 配置能力 | 普通组织者不写代码即可配置规则 |
| 隔离正确性 | 跨组织访问测试零遗漏 |
| 故障恢复 | 自动化失败可在 UI 看到并恢复 |

## 风险与反模式

- 组织化只加 `org_id` 不做查询边界 → 隔离漏洞；必须先写跨组织用例。
- Workflow 直接写表或绕过命令 → 第二业务系统；所有动作必须走 `executeCommand`。
- 为每条规则复制模板 → 维护成本爆炸；复用同一引擎与 adapter。
- 先做插件 SDK → 契约未稳定；先做 Webhook/只读 API。
- 同时铺开五个新 Capability → 深度不足；每阶段只选一个深化点。

## 非目标

- 支付、订单、发票、营销自动化。
- 多租户 schema-per-tenant 或数据库分片。
- 图形化工作流编辑器。
- 第三方插件市场。
