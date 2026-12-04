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

1. **Organization 是主办方数据的租户边界，不是所有参与者的成员关系。**
   - 新增 `organization`、`organization_member`（主办方成员）与 `scoped_grant`
     （组织级/活动级能力授权）。
   - 每个 `activity` 必须属于且只属于一个 `organization`。
   - 组织边界约束的是主办方内部 API、导出、实时 topic 与归档；**参赛者、评委、
     观众、持票人不需要成为组织成员**，他们的访问由报名关系、评委指派、票据或
     一次性 grant 决定。
2. **五类主体分开授权。**

   | 主体 | 授权依据 | 不是 |
   | --- | --- | --- |
   | 主办方成员 | `organization_member` + 组织角色 + scoped grant | 不是“所有账号自动属于组织” |
   | 参赛者 | 报名记录 / 参与者账号 + 活动公开码 | 不是组织成员 |
   | 评委 | 评委指派 / judge entry grant | 不是组织成员 |
   | 观众 / 投票人 | 票据或投票凭证 | 不是组织成员 |
   | 公开访客 | 公开码 + 公开读模型白名单 | 不是任何内部主体 |

3. **有效权限由三层取交集，不能直接复用账号全局权限。**

   ```text
   EffectivePermission =
     Membership
     ∩ OrganizationRoleGrant
     ∩ ScopedGrant(organization | activity)
     ∩ ActivityCapability
   ```

   - `local_account.permissions` 只作为迁移前的输入，不再直接决定组织内权限；
     迁移后账号全局权限要么清零，要么只保留系统管理员的显式例外。
   - 组织角色只授予组织级动作（建活动、管成员、管组织设置）；活动能力必须由
     活动级 grant 或组织级显式 grant 授予。
4. **应用层显式 scoping 为主，RLS 作为后续纵深防御。**
   - 所有主办方 activity 查询、命令、导出、归档、实时 topic 必须带
     `organization_id`。
   - 第一版不用 RLS 作为主要隔离手段；等列与非空约束稳定后，再评估
     `FORCE ROW LEVEL SECURITY` 作为第二道防线。
5. **迁移只纳入明确授权的主办方账号。**
   - 迁移创建 `default` 组织，把既有 activity 归入；**只有原本具备主办方权限的
     账号**才成为成员，并按最小角色初始化。
   - 普通参赛者账号保持“账号”身份，不获得组织成员、管理或任何组织级能力。
   - 不能从“账号存在”推断组织归属；无法判定的账号需要人工确认。
6. **采用 Expand → Migrate → Contract 的滚动升级顺序。**
   - 先加可空列/新表/兼容路径；旧版本仍可写入。
   - 回填并升级所有运行时；混合版本验证通过后再收紧 `NOT NULL` 与删除兼容路径。
   - 发布后修正归属走新命令，不直接改表。
7. **公开码仍是定位符，不是授权凭证。**
   - 公开码全平台唯一；公开页不要求登录，但组织成员、内部统计、配置不进入
     公开读模型。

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

- 所有主办方 repository 的 activity 读取、analytics 批量读取、归档、导出、实时
  topic 都要加组织条件；这是一次横切改造，不是一张新表。
- `ActorContext` 需要区分“主办方成员上下文”和“参与者/评委/观众上下文”；
  后台任务必须在 payload 中携带 `organization_id`，不能从 HTTP 请求推断。
- 参赛者报名、评委评分、投票与个人状态路径不能加组织成员检查，否则会回归；
  它们改为显式检查 participation / assignment / ticket / grant。
- 现有测试必须新增**跨组织隔离**与**主体类型**用例：A 组织成员读不到 B 的活动；
  参赛者不能管理组织；评委只能访问被指派的活动；缺组织上下文时 fail closed。
- 组织级统计、共享资源、模板、长期资产可以在后续版本建立在同一边界上，不再
  另造租户概念。
- 公开码、二维码、嵌入页的行为不变；只是主办方读模型多一层组织归属。

## 验证

- 迁移测试：默认组织回填、只有主办方账号成为成员、普通参赛者不获得管理权限、
  NOT NULL 后无组织活动被拒绝。
- 授权矩阵测试：五类主体各自的允许/拒绝路径。
- 隔离契约测试：跨组织读/写/导出/实时/归档全部拒绝；缺上下文 fail closed。
- 滚动升级测试：旧版本 API + 新 schema、新版本 API + 旧会话、回滚到 Contract
  之前。
- Consumer Graph：新增组织路由与读模型必须可发现，`graph:check` 零未解析边。
- 现有活动、报名、评审、Live、归档、导出回归全部通过。

## 参考

- pretix Teams：<https://docs.pretix.eu/guides/teams/>
- pretix permission implementation：<https://docs.pretix.eu/dev/development/implementation/permissions.html>
- eventyay Teams / permissions：<https://docs.eventyay.com/reference/permissions.html>
- Indico roles and protection：<https://learn.getindico.io/>
- PostgreSQL RLS 多租户实践：<https://tsecurity.de/de/3399689/sichere-programmierung/postgresql-row-level-security-for-multi-tenant-saas/>
