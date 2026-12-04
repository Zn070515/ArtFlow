# 2026-12-04 Organization / Workflow 设计评审响应

- **Status**: addressed（文档已修订，待二次评审）
- **Date**: 2026-12-04
- **Reviewed HEAD**: `046ffc9b`
- **Review source**: 外部评审（`advices/ChatGPT.md`），以下仅记录处理结果

## 处理矩阵

| # | 评审问题 | 处理 | 落点 |
| --- | --- | --- | --- |
| 1 | 默认组织迁移可能把普通参赛者提升为管理员 | 迁移只纳入明确授权的主办方账号；参赛者保持参与者身份；无法判定的人工确认 | ADR-0058 §决策 5；Org spec §4.2；Plan M0 |
| 2 | 组织成员边界与参与者入口未区分 | 新增五类主体授权矩阵；参赛者/评委/观众不使用组织成员检查 | ADR-0058 §决策 2；Org spec §2.3–2.4 |
| 3 | Workflow 示例使用不存在的事件/命令 | 改为 W1 内置确定性规则：`ActivityActivated→tasks.sync`、`RosterFinalized→attendance.point.create`、`ActivityClosed→archive.activity.archive`；明确否掉 `RegistrationApproved` 与“归档草稿” | Workflow spec §6 |
| 4 | 双层权限仍依赖账号全局权限 | EffectivePermission = Membership ∩ OrgRoleGrant ∩ ScopedGrant ∩ ActivityCapability；账号全局权限不再直接决定组织内权限 | ADR-0058 §决策 3；Org spec §2.4 |
| 5 | Workflow 复用 `published_at` 会与投影 Relay 冲突 | 新增独立 `workflow_inbox` 与 `workflow_subscription`；不修改 `published_at` | Workflow spec §2、§3.1 |
| 6 | 幂等键包含 `release_version` 会导致跨版本重复执行 | 幂等键改为 `(org, definition, event)`；首次受理固定 release；显式 Replay 才能重跑 | Workflow spec §0、§3.1、§4 |
| 7 | 迁移顺序不满足滚动升级 | 改为 Expand → Migrate → Contract，增加混合版本验证与回滚矩阵 | Org spec §4；Plan M1 Task 2 |
| 8 | 组织切换未隔离前端缓存 | 组织 ID 纳入所有组织相关 Query Key；切换时取消在途请求并清理旧缓存 | Org spec §5.2；Plan M1 Task 4 |
| 9 | 性能报告“无泄漏”表述过强、证据单薄 | 改为“未发现已证实泄漏，但存在随数据量线性增长的内存路径”；列出下一次抽样指标 | Audit doc §0、§3 |

## 仍需决定

- `scoped_grant` 第一版是固定角色模板还是任意 capability 组合。
- 系统管理员是否保留跨组织 `*` 权限。
- W1 三条规则中 `archive.activity.archive` 的前置条件失败时，是否允许人工重试。
- 默认组织由迁移创建，还是部署脚本 + 主办方清单。

## 验证入口

- 设计评审通过前不进入 M1 编码。
- M1 的第一个 PR 必须先提交会失败的跨组织与五类主体用例。
- W1 的第一个 PR 必须先提交独立 Inbox、跨版本幂等与投影 Relay 互不干扰的用例。
