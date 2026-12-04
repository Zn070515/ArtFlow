# Organization Foundation 设计

- **Status**: proposed
- **Date**: 2026-12-04
- **Scope**: 组织、成员、角色、活动归属、组织级隔离；不改活动生命周期、发布语义、评分与结果规则
- **相关**: [ADR-0058](../../architecture/adr/0058-organization-tenancy.md)、[GOAL](../../../GOAL.md)、[下一步里程碑计划](../plans/2026-12-04-organization-workflow-stage.md)

## 0. 结论

1. **Organization 是主办方数据的租户根，不是所有参与者的成员关系**：
   `activity` 必须属于一个组织；账号是全局身份，主办方通过 `organization_member`
   获得组织角色，参赛者/评委/观众通过各自的参与关系访问。
2. **有效权限三层取交集**：
   `Membership ∩ OrganizationRoleGrant ∩ ScopedGrant ∩ ActivityCapability`。
   不能只检查“组织成员 + 账号全局 capability”，否则一个在 A 组织有
   `competition.manage`、在 B 组织只是普通成员的人，会在 B 获得赛事权限。
3. **五类主体分开授权**：主办方成员、参赛者、评委、观众/投票人、公开访客；
   参赛者与观众路径不得加组织成员检查。
4. **应用层显式 scoping 是主隔离**：所有主办方活动读、命令、分析、导出、归档、
   实时 topic 都带 `organization_id`；RLS 只作为后续纵深防御。
5. **迁移只纳入明确授权的主办方账号**：既有活动归入 `default` 组织；普通参赛者
   账号不获得组织成员或管理角色；新活动必须显式带组织。
6. **公开码仍是定位符**：公开页不要求登录，公开读模型不暴露成员、内部统计或
   组织配置。

## 1. 目标与非目标

### 目标

- 一个账号可以属于多个组织，并在组织之间切换。
- 组织可以长期持有活动、成员、模板和共享资源，而不是每次活动重新建账号。
- 跨组织读、写、导出、归档、实时订阅全部拒绝；缺组织上下文 fail closed。
- 现有活动、报名、评审、Live、结果、归档行为不变，只是多一层归属。

### 非目标

- 不做计费、套餐、配额与商业订阅。
- 不做组织级工作流（另见 Workflow 设计）。
- 不做组织级公开主页或品牌定制（后续版本）。
- 不把账号权限从 capability 字符串改成 RBAC 重写；第一版只是加组织边界。

## 2. 领域模型

### 2.1 表

```text
organization
  id            varchar pk
  name          text not null
  slug          varchar unique not null
  status        'active' | 'archived'
  revision      integer
  created_at / updated_at

organization_member
  organization_id  fk organization
  account_id       fk account
  role             'owner' | 'admin' | 'operator' | 'viewer'
  status           'active' | 'invited' | 'disabled'
  revision         integer
  primary key (organization_id, account_id)

scoped_grant
  id               varchar pk
  organization_id  fk organization
  scope            'organization' | 'activity'
  activity_id      fk activity null       -- scope=activity 时必填
  capability       varchar                -- 现有 capability 权限字符串
  role             'owner' | 'admin' | 'operator' | 'viewer' | 'participant_worker'
  created_by / created_at / revision

activity
  organization_id  fk organization not null   -- 新增
```

- `owner` 至少一人；`owner` 可以转移，但不能把最后一个 owner 降级。
- `viewer` 只读组织与活动；`operator` 可以进入 Ops/Live；`admin` 可以管理成员与
  组织设置；`owner` 额外可以归档组织与转移所有权。
- `scoped_grant` 是活动能力的唯一来源；组织角色只授予组织级动作，不自动授予
  `competition.manage`、`registration.review` 等业务能力。
- 账号的 `local_account.permissions` 在迁移后不再直接参与组织内授权；只保留
  系统管理员例外（需要单独 ADR/配置）。

### 2.3 五类主体的授权矩阵

| 动作 | 主办方成员 | 参赛者 | 评委 | 观众/投票人 | 公开访客 |
| --- | --- | --- | --- | --- | --- |
| 读公开活动页 | ✅（也可匿名） | ✅ | ✅ | ✅ | ✅ |
| 报名 / 补交 / 查看个人状态 | ❌（除非也报名） | ✅ | ❌ | ❌ | ❌ |
| 提交评分 | ❌（除非也是评委） | ❌ | ✅ 被指派活动 | ❌ | ❌ |
| 投票 | ❌（除非持票） | 视票据 | ❌ | ✅ 有效凭证 | ❌ |
| 审核报名 / 材料 | ✅ 需要 scoped grant | ❌ | ❌ | ❌ | ❌ |
| 管理组织 / 成员 | ✅ 组织角色 | ❌ | ❌ | ❌ | ❌ |
| 导出 / 归档 | ✅ 需要 scoped grant | ❌ | ❌ | ❌ | ❌ |

**关键约束**：参赛者账号不是组织成员；评委不是组织成员；持票观众不进入
`organization_member`。它们分别由报名记录、评委指派、票据/投票凭证授权。

### 2.4 有效权限

```text
EffectivePermission =
  Membership(active)
  ∩ OrganizationRoleGrant(action)
  ∩ ScopedGrant(capability, organization | activity)
  ∩ ActivityCapability(enabled)
```

- 缺任一层即拒绝；缺组织上下文 fail closed。
- 组织级动作（建活动、管成员）只需要 Membership ∩ Role；活动动作需要四层。
- 参赛者/评委/观众路径不计算该公式，使用各自的 participation/assignment/ticket
  检查。

### 2.2 公开码

- 公开码继续全平台唯一，作为公开页定位符。
- 公开读模型只返回活动公开信息；组织名称可作为展示字段，但不返回组织内部 ID、
  成员、统计或配置。

## 3. 隔离如何进入系统

### 3.1 身份与请求

- 账号仍是全局身份；登录后返回 `organizations: [{ id, name, role }]`。
- 组织级路由使用 `/api/organizations/:organizationId/...`。
- 活动级路由保持 `/api/activities/:id/...`，服务端从活动读取
  `organization_id`，再校验当前账号的成员身份。
- 不信任客户端传来的组织 ID；只接受服务端解析出的成员关系。

### 3.2 命令

- `ActorContext` 增加 `organizationId`（当前组织）与主体类型
  （`organizer` / `participant` / `judge` / `audience`）。
- **主办方命令**在 `executeCommand` 之前确认：
  1. 账号是活动所属组织的 active 成员；
  2. 组织角色允许该动作类别；
  3. `scoped_grant` 授予该 capability；
  4. 活动 capability 已启用。
- **参赛者命令**（报名、材料、个人状态）检查报名关系与参与者账号，不检查组织
  成员。
- **评委命令**检查评委指派/grant；**投票命令**检查票据或投票凭证。
- 审计与 receipt 记录 `organizationId`（主办方命令）或参与主体身份（参与者
  命令）；跨组织命令返回 `FORBIDDEN`，不泄露活动是否存在。

### 3.3 读模型

- `listActivities` 改为 `listActivitiesForOrganization(organizationId)`。
- 所有按活动读取的 repository 先验证组织归属；批量接口（analytics、risk board）
  在 SQL 中带 `organization_id`。
- 公开读模型按公开码读取，不要求组织上下文，但返回字段白名单不变。

### 3.4 实时、后台与导出

- Realtime topic 的 `authorize` 增加组织成员检查；topic 字符串不携带组织 ID 作为
  授权依据。
- Worker 处理的 outbox 事件必须携带 `organization_id`；邮件、归档、导出按组织
  作用域执行。
- 导出与归档审计增加 `organizationId`；跨组织导出直接拒绝。

## 4. 迁移：Expand → Migrate → Contract

现有部署支持滚动升级（API/Worker 多副本、镜像不可变）。迁移不能假设一次停机
完成，也不能让旧版本 API 在新 schema 上写失败。

### 4.1 Expand

1. 创建 `organization`、`organization_member`、`scoped_grant`。
2. `activity` 增加**可空** `organization_id`；旧版本仍可创建无组织活动。
3. 增加兼容读取：无 `organization_id` 的活动归入待迁移集合，不直接拒绝。
4. 部署新版本 API/Worker/Realtime/Web，允许混合版本运行。

### 4.2 Migrate

1. 创建 `default` 组织。
2. **只把明确的主办方账号纳入成员**：
   - 具备主办方 capability（studio/ops/registration/competition/...）的账号；
   - 由人工确认的账号（部署清单或管理命令）；
   - 普通参赛者账号保持参与者身份，不获得成员或管理角色。
3. 回填 `activity.organization_id`；无法判定归属的活动进入人工清单。
4. 为每个成员生成最小 `scoped_grant`；不把账号全局权限直接复制成组织授权。
5. 运行混合版本验证：旧 API 写活动、新 API 读活动、会话、导出、归档、实时。

### 4.3 Contract

1. 确认旧版本副本全部退出。
2. `activity.organization_id` 设 `NOT NULL` 与外键。
3. 删除“无组织活动”的兼容读取路径。
4. 全部新活动创建必须带组织；旧路径返回明确错误。

### 4.4 回滚矩阵

| 阶段 | 允许回滚到 | 数据动作 |
| --- | --- | --- |
| Expand 后 | 旧版本 API/Worker | 新表可保留；旧代码忽略新列 |
| Migrate 中 | 旧版本 API/Worker | 停止回填；保留可空列；不删除组织数据 |
| Contract 前 | 新版本 N-1 | 恢复兼容读取；不要删除新列 |
| Contract 后 | 只能前滚修复 | 通过新命令修正归属；不直接改表 |

迁移必须可重复执行；回填与成员导入都要有幂等键。

## 5. API 与 UI 最小面

### 5.1 API

```text
GET    /api/organizations
POST   /api/organizations
GET    /api/organizations/:id
PATCH  /api/organizations/:id
GET    /api/organizations/:id/members
POST   /api/organizations/:id/members
PATCH  /api/organizations/:id/members/:accountId
```

- 活动创建请求增加 `organizationId`（必填）。
- 现有活动路由不改变 URL，只增加组织校验。
- `GET /api/activities` 返回当前组织（或当前账号可见组织）的活动；第一版要求
  显式 `organizationId` 查询参数，避免“全局默认”。

### 5.2 UI

- Console topbar 增加组织切换器；切换后取消在途请求、清理旧组织缓存、刷新活动
  列表与路由上下文。
- **所有组织相关 Query Key 必须包含 `organizationId`**，例如
  `["workspace-activities", organizationId]`、
  `["workspace-analytics", organizationId, ids]`、
  `["ops-risks", organizationId]`。不能只靠切换时 `invalidateQueries`。
- 切换组织时同时清理：活动列表、analytics、risk board、Live/Studio 状态、
  成员列表；保留跨组织通用的 `me` 会话。
- `/accounts` 增加组织成员管理入口；活动创建向导要求选择组织。
- 公开页不增加组织切换。

## 6. Test architecture（测试架构）

- **Contracts / capabilities**：不新增 capability；新增组织生命周期（active →
  archived）与成员角色契约；活动归属是 `activity` 的字段约束，不是新 capability。
- **Consumers / read models**：`listActivities`、analytics 批量读、risk board、
  导出、归档、realtime topic、公开读模型；`graph:check` 必须零未解析边。
- **Lifecycle / terminal guards**：组织归档后不能创建活动或新增成员；最后一个
  owner 不能降级；成员 disabled 后现有会话在下一次请求失效。
- **Mode isolation**：组织边界与 test/rehearsal/formal 正交；隔离测试分别覆盖
  两种模式。
- **主体矩阵**：五类主体各自的允许/拒绝用例；参赛者不可管理组织、评委只能访问
  指派活动、观众只能使用有效票据、公开访客只能读公开白名单。
- **Adapters**：不新增 contract adapter；复用现有 route/DB integration harness，
  新增跨组织 A/B 与五类主体场景。
- **Fault / recovery**：缺组织上下文 fail closed；成员撤权后实时连接在下一次
  revalidate 关闭；迁移中途失败可重试；跨组织写入返回 FORBIDDEN 且不产生 fact。
- **滚动升级**：旧 API + 新 schema、新 API + 旧会话、混合副本、Contract 前回滚。
- **前端缓存**：切换组织后旧 Query Key 不可见；多标签页与浏览器前进后退。
- **Why existing tests are insufficient**：现有测试都在单租户全局数据上运行，
  没有 A/B 组织，也没有“活动属于谁”和五类主体的区分。
- **Anti-bloat**：复用现有 `executeCommand`、analytics batch、realtime authorize；
  不为组织复制一套权限、事件或读模型。
- **Gates**：`pnpm run check`、`pnpm run test`、`schema:check`、`graph:check`、
  `uv run pytest tests/gates -q`、Web E2E（组织切换 + 跨组织 404/403）。

## 7. 待确认

- 组织角色命名是否沿用 `owner/admin/operator/viewer`，还是映射到现有
  capability 分组？
- 一个账号是否允许同时属于多个组织（本设计假定允许）？
- 公开页是否展示组织名称（展示不构成授权）？
- 默认组织由迁移创建，还是由部署脚本创建并显式导入主办方清单？
- `scoped_grant` 第一版是否只支持固定角色模板，还是允许任意 capability 组合？
- 系统管理员（跨组织）是否保留 `*` 权限，还是改成独立的运维入口？
