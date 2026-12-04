# Organization Foundation 设计

- **Status**: proposed
- **Date**: 2026-12-04
- **Scope**: 组织、成员、角色、活动归属、组织级隔离；不改活动生命周期、发布语义、评分与结果规则
- **相关**: [ADR-0058](../../architecture/adr/0058-organization-tenancy.md)、[GOAL](../../../GOAL.md)、[下一步里程碑计划](../plans/2026-12-04-organization-workflow-stage.md)

## 0. 结论

1. **Organization 是唯一租户根**：`activity` 必须属于一个组织；账号是全局身份，
   通过 `organization_member` 获得组织内角色。
2. **双层权限**：组织角色决定“能不能进入这个组织、能不能建活动/管成员”；
   活动 capability 权限决定“在具体活动里能做什么”。两者都成立才放行。
3. **应用层显式 scoping 是主隔离**：所有活动读、命令、分析、导出、归档、实时
   topic 都带 `organization_id`；RLS 只作为后续纵深防御。
4. **迁移到默认组织**：既有活动全部归入 `default` 组织；新活动必须显式带组织。
5. **公开码仍是定位符**：公开页不要求登录，公开读模型不暴露成员、内部统计或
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

activity
  organization_id  fk organization not null   -- 新增
```

- `owner` 至少一人；`owner` 可以转移，但不能把最后一个 owner 降级。
- `viewer` 只读组织与活动；`operator` 可以进入 Ops/Live；`admin` 可以管理成员与
  组织设置；`owner` 额外可以归档组织与转移所有权。
- 活动 capability 权限仍按现有 `ActorContext.permissions` 判断，但只在成员身份
  成立后生效。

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

- `ActorContext` 增加 `organizationId`（当前组织）。
- `executeCommand` 之前，命令服务必须确认：
  1. 账号是活动所属组织的 active 成员；
  2. 组织角色允许该动作类别；
  3. 活动 capability 权限允许该命令。
- 审计与 receipt 记录 `organizationId`；跨组织命令返回 `FORBIDDEN`，不泄露活动
  是否存在。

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

## 4. 迁移

1. 创建 `organization` 与 `organization_member`。
2. 创建 `default` 组织；把所有现有 `account` 以 `owner` 或 `admin` 纳入
   （由部署者决定；本地开发默认 `owner`）。
3. `activity` 增加可空 `organization_id`，回填默认组织。
4. 设置 `NOT NULL` 与外键；新增组织路由与校验。
5. 删除“无组织活动”的读取路径；所有新活动创建必须带组织。
6. 运行跨组织隔离测试与全量回归。

迁移必须可重复执行；回滚只允许在 `NOT NULL` 之前。发布后修正组织归属通过新
命令完成，不直接改表。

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

- Console topbar 增加组织切换器；切换后刷新活动列表与路由上下文。
- `/accounts` 增加组织成员管理入口；活动创建向导要求选择组织。
- 公开页不增加组织切换。

## 6. 测试架构

- **Contracts / capabilities**：不新增 capability；新增组织生命周期（active →
  archived）与成员角色契约；活动归属是 `activity` 的字段约束，不是新 capability。
- **Consumers / read models**：`listActivities`、analytics 批量读、risk board、
  导出、归档、realtime topic、公开读模型；`graph:check` 必须零未解析边。
- **Lifecycle / terminal guards**：组织归档后不能创建活动或新增成员；最后一个
  owner 不能降级；成员 disabled 后现有会话在下一次请求失效。
- **Mode isolation**：组织边界与 test/rehearsal/formal 正交；隔离测试分别覆盖
  两种模式。
- **Adapters**：不新增 contract adapter；复用现有 route/DB integration harness，
  新增跨组织 A/B 场景。
- **Fault / recovery**：缺组织上下文 fail closed；成员撤权后实时连接在下一次
  revalidate 关闭；迁移中途失败可重试；跨组织写入返回 FORBIDDEN 且不产生 fact。
- **Why existing tests are insufficient**：现有测试都在单租户全局数据上运行，
  没有 A/B 组织，也没有“活动属于谁”的概念。
- **Anti-bloat**：复用现有 `executeCommand`、analytics batch、realtime authorize；
  不为组织复制一套权限、事件或读模型。
- **Gates**：`pnpm run check`、`pnpm run test`、`schema:check`、`graph:check`、
  `uv run pytest tests/gates -q`、Web E2E（组织切换 + 跨组织 404/403）。

## 7. 待确认

- 组织角色命名是否沿用 `owner/admin/operator/viewer`，还是映射到现有
  capability 分组？
- 一个账号是否允许同时属于多个组织（本设计假定允许）？
- 公开页是否展示组织名称（展示不构成授权）？
- 默认组织的迁移由部署脚本还是迁移内自动创建？
