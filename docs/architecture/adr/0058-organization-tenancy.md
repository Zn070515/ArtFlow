# ADR-0058: Organization 是活动与数据的租户边界

- **Status**: proposed
- **Date**: 2026-12-04
- **Related**: [0057](0057-ambient-os-visual-direction.md)、[Organization 设计](../../artflow-plus/specs/2026-12-04-organization-foundation-design.md)

## 背景

当前 `activity`、`account`、`local_session`、`audit_entry`、`outbox` 都是全局表，
没有任何组织或租户列。权限按账号上的 capability 字符串判断，活动列表、分析、
归档、导出和实时 topic 都不区分“属于谁”。

`GOAL.md` 的平台层已经预留了 “organization context”，但代码没有落地。与成熟
活动平台对照，这个缺口很明确：

- pretix 以 Organizer 为根，Team 承载 organizer 级与 event 级权限，API token
  绑定到 Team；
- eventyay 沿用同一模型：organizer → teams → 权限集，团队可作用于全部活动或
  指定活动；
- Indico 以 Category + Event 组织，Event Role 是事件范围内的权限组，Category
  Manager 可以管理其下的活动。

这些产品共同说明：**活动不是孤立的根对象，组织才是长期使用的容器。**

## 决策

1. **Organization 是唯一租户边界。**
   - 新增 `organization` 与 `organization_member`（成员、角色）。
   - 每个 `activity` 必须属于且只属于一个 `organization`。
   - 组织之外的账号不能通过任何 API、导出、实时 topic 或归档访问该活动。
2. **权限分为两层。**
   - 组织层：`owner` / `admin` / `operator` / `viewer`（具体命名在 spec 固定），
     决定成员能否创建活动、管理成员、管理组织设置。
   - 活动层：继续使用现有 capability 权限字符串，但**只在组织成员身份成立后
     生效**；组织角色不能越过活动生命周期和 release 规则。
3. **应用层显式 scoping 为主，RLS 作为后续纵深防御。**
   - 所有 activity 查询、命令、导出、归档、实时 topic 必须带 `organization_id`。
   - 第一版不用 RLS 作为主要隔离手段；等列与非空约束稳定后，再评估
     `FORCE ROW LEVEL SECURITY` 作为第二道防线。
4. **现有数据迁移到一个默认组织。**
   - 迁移创建 `default` 组织，把所有既有 activity 与账号纳入；
   - `activity.organization_id` 先可空、回填、再设 NOT NULL；
   - 新活动必须显式指定组织，不再允许“无组织”活动。
5. **公开码仍是定位符，不是授权凭证。**
   - 公开码可以在全平台唯一；读取公开页不要求登录，但组织元数据、成员、
     内部统计不进入公开读模型。

## 替代方案

- **每组织一个 schema / 数据库**：隔离强，但迁移、连接池、备份与跨组织统计
  成本高；对当前规模不划算。
- **只靠 PostgreSQL RLS**：策略可以防漏，但如果应用层查询本身不携带组织上下文，
  后台任务、导出、实时 topic 仍会漏；RLS 不能替代显式 scoping。
- **保持全局模型，只在 UI 过滤**：这不是隔离，任何直接 API 调用都能越过；
  不选。
- **把账号本身当作组织**：一个人无法属于多个组织，也无法把活动交接给团队；
  不选。

## 后果

- 所有 repository 的 activity 读取、analytics 批量读取、归档、导出、实时 topic
  都要加组织条件；这是一次横切改造，不是一张新表。
- `ActorContext` 需要携带“当前组织”或“组织成员集合”；后台任务必须在 payload
  中携带 `organization_id`，不能从 HTTP 请求推断。
- 现有测试必须新增**跨组织隔离**用例：A 组织的成员读不到、写不到、导不出 B
  组织的活动；缺组织上下文时 fail closed。
- 组织级统计、共享资源、模板、长期资产可以在后续版本建立在同一边界上，不再
  另造租户概念。
- 公开码、二维码、嵌入页的行为不变；只是内部读模型多一层组织归属。

## 验证

- 迁移测试：默认组织回填、NOT NULL、无组织活动被拒绝。
- 隔离契约测试：跨组织读/写/导出/实时/归档全部拒绝；缺上下文 fail closed。
- Consumer Graph：新增组织路由与读模型必须可发现，`graph:check` 零未解析边。
- 现有活动、报名、评审、Live、归档、导出回归全部通过。

## 参考

- pretix Teams：<https://docs.pretix.eu/guides/teams/>
- pretix permission implementation：<https://docs.pretix.eu/dev/development/implementation/permissions.html>
- eventyay Teams / permissions：<https://docs.eventyay.com/reference/permissions.html>
- Indico roles and protection：<https://learn.getindico.io/>
- PostgreSQL RLS 多租户实践：<https://tsecurity.de/de/3399689/sichere-programmierung/postgresql-row-level-security-for-multi-tenant-saas/>
