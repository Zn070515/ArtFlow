# Architecture Decision Records

ArtFlow-Plus 的架构决策。状态：`proposed`（规划中）、`accepted`（已采用）、
`superseded`（被替代）。

| ADR | 决策 | 状态 |
| --- | --- | --- |
| [0001](0001-modular-monolith.md) | v2 是模块化单体，Capability 是模块边界 | accepted |
| [0002](0002-typescript-stack.md) | TypeScript Baseline：Node 24 / Fastify 5 / TypeBox / Kysely / pg-boss / React 19 | accepted |
| [0003](0003-postgres-outbox-worker.md) | PostgreSQL 事实源；事务 outbox + pg-boss | accepted |
| [0004](0004-command-event-readmodel.md) | Command / event / Fact·Decision·Snapshot·Projection | accepted |
| [0005](0005-testing-and-golden.md) | 测试金字塔 + golden fixtures + property tests | accepted |
| [0006](0006-legacy-coexistence.md) | Strangler 共存与按切片 cutover | superseded by 0036 |
| [0007](0007-auth-and-capabilities.md) | 本地会话 + capability token；公开码不是凭证 | accepted |
| [0008](0008-deployment-topology.md) | 单来源、不可变镜像、web/media/realtime 分层 | accepted |
| [0009](0009-capability-model.md) | Capability 是模块边界，Activity 是薄容器 | accepted |
| [0010](0010-opaque-capability-definitions.md) | Capability 定义对 Activity 编译器不透明 | accepted |
| [0011](0011-execution-runtime.md) | durable command、outbox 投影/重放、SSE + HTTP 恢复（SSE 传输由 ADR-0029 取代） | accepted |
| [0012](0012-actor-and-audit.md) | ActorContext 与审计是 command 的标准副产物 | accepted |
| [0013](0013-plus-capability-ownership.md) | Competition 拥有 Evaluation；Voting 对 Ticketing 条件依赖 | accepted |
| [0014](0014-publishing-ownership.md) | Publishing 拥有结果确认与发布 | accepted |
| [0015](0015-archive-package-and-storage.md) | 归档包白名单、本地卷存储、仅正式发布可归档 | accepted |
| [0016](0016-web-shell-and-public-portal.md) | Web 壳、代理与公开结果页 | accepted |
| [0017](0017-cookie-session-and-registration-loop.md) | Cookie 会话、CSRF 与报名闭环 | accepted |
| [0018](0018-studio-guided-expert-and-authority.md) | Studio guided/expert 编辑与变更权限 | accepted |
| [0019](0019-live-console-and-judge-entry.md) | Live 控制台读取模型与 capability 评委入口 | accepted |
| [0020](0020-mode-hardening.md) | 执行模式隔离：分数/选票/排名按 mode 归集 | accepted |
| [0021](0021-legacy-bundle-import.md) | v1 两段式 bundle 导入与对账 | superseded by 0036 |
| [0022](0022-event-feed-authorization.md) | 运营事件流需要运营权限 | accepted |
| [0023](0023-cutover-topology-and-rollback.md) | 主域名整体替换与首次写入前的回滚边界 | superseded by 0036 |
| [0024](0024-pack-definitions-and-shapes.md) | Pack 默认 definition 与三类活动验证 | accepted |
| [0025](0025-grouping-capability.md) | 分组是独立 capability；四态生命周期与 append-only 成员 | accepted |
| [0026](0026-vote-result-publishing.md) | 投票结果是 publishing 的一种来源；解耦 competition | accepted |
| [0027](0027-realtime-core.md) | 受保护的单一实时核心（协议/服务端/客户端） | accepted |
| [0028](0028-participant-vote-page.md) | 参与者投票页与公开读；只公开 formal 场次 | accepted |
| [0029](0029-live-realtime-invalidation.md) | Live 失效提示迁移到实时核心，SSE 退役 | accepted |
| [0030](0030-authority-closure.md) | 命令 scope 冻结、结果来源身份与消费失效、读面契约、浏览器不返回 bearer token | accepted |
| [0031](0031-operational-adoption.md) | 历史导入与运营接管分离、按来源消费、公开 selector fail-closed、runtime contract v2 | superseded by 0036 |
| [0032](0032-semantic-adoption-closure.md) | Adoption Definition 由 bundle 生成、canonical round id、registration lifecycle、媒体桥、语义 readiness | superseded by 0036 |
| [0033](0033-participant-material-cutover.md) | MaterialCheck 进 bundle、补交 capability、原子材料上传、生产媒体卷、Unicode 路径、128 MiB 传输上限 | superseded by 0036 |
| [0034](0034-portal-console-shell-split.md) | 公开 Portal 与运营 Console 双壳；品牌 token 共享，页面骨架与动效分离 | accepted |
| [0035](0035-participant-account-claim.md) | 通过一次性 fragment Claim 认领导入的参与者身份 | superseded by 0036 |
| [0036](0036-single-main-line.md) | main 单线承载 v2；删除 v1 兼容层与 Django 源码（源码保留在 tag `v1.0.2`） | accepted |
| [0037](0037-http-route-modules-and-schema-drift.md) | HTTP 路由按 surface 拆模块；schema drift gate 阻断类型/迁移漂移 | accepted |
| [0038](0038-attendance-observational-authority.md) | 签到是独立的观测 capability；票据签到与 redeem 分离；绑定 check-in session | accepted |
| [0039](0039-judge-session-replay.md) | judge session token 由 session id 确定性派生；重放返回同一 session 的可用凭证 | accepted |
| [0040](0040-live-projection-sticky-recovery.md) | Live Projection block 必须 sticky；读面暴露 stale；显式 rebuild 恢复 | accepted |
| [0041](0041-contract-harness.md) | 契约测试用仓库内小型 Descriptor + Adapter harness；真实 PostgreSQL；不引入 Pact Broker | accepted |
| [0042](0042-live-account-authorization.md) | 授权读取账号当前状态；会话快照不参与授权；账号管理由 account.manage 收口 | accepted |
| [0043](0043-runtime-blocker-hardening.md) | 公共限流按 visitor、600 MiB 流式材料、ballot 锁顺序、归档异步 ZIP、投影恢复入口、日志/指标（材料上限数值已被 0056 取代） | accepted |
| [0044](0044-ha-identity-and-recovery.md) | 多副本 + S3 存储 + CNPG/PITR、TOTP/OIDC、SMTP 密码找回、手动 release readiness | accepted |
| [0045](0045-outbox-email-notifications.md) | worker 扫描 outbox 发送报名/审核/日程/赛果邮件；cursor + 去重 + 重试 | accepted |
| [0046](0046-resources-booking-authority.md) | resources 定义随 release 冻结；预约 draft/confirmed/cancelled；advisory lock 裁决冲突 | accepted |
| [0047](0047-notification-and-storage-reliability.md) | 邮件领取租约与 settle 游标；收件人不截断；归档 Range 不重算全量哈希；封面延迟回收；编译异常转 issue | accepted |
| [0048](0048-public-program-and-recovery-closure.md) | 公开节目单只来自正式发布；游标只增不减；封面事务失败补偿；就绪校验全部迁移；归档版本固定 | accepted |
| [0049](0049-notification-reconcile-and-cover-intent.md) | 1 小时滞后 reconcile 补发乱序 outbox；封面上传先写意图行；GC 保护当前引用；投递默认 100/轮 | accepted |
| [0050](0050-audit-followups-program-reconcile-material.md) | 未发布节目单 404；reconcile 游标只进不退；材料晚到 attach 拒绝 | accepted |
| [0051](0051-audit-residual-closure.md) | 会话 token 只存摘要；TOTP 防重放；归档/材料崩溃回收；反馈权限下沉；登录来源校验；CSP 收紧 | accepted |
| [0052](0052-review-fixes-session-mfa-storage.md) | 会话返回原始 token 供续期/CSRF；关闭 MFA 消费步；GC 加锁；封面预检；补索引与毫秒规范化 | accepted |
| [0053](0053-reliability-invariants-gate.md) | 可靠性模式写成结构门禁；CodeQL 例外改为代码内注释；补会话续期与 MFA 行为测试 | accepted |
| [0054](0054-global-audit-realtime-and-upgrade.md) | 实时订阅随会话/权限撤权；会话摘要改为 expand-contract；补偿失败保留 intent；材料用上传序号 | accepted |
| [0055](0055-cross-module-seams.md) | Outbox 分区锁保证提交顺序；命令重放前重验权限；实时异常隔离；跨模块 seam 契约清单 | accepted |
| [0056](0056-material-upload-ceiling-800mib.md) | 材料上传上限由 600 MiB 提升到 800 MiB，传输与领域口径保持一致 | accepted |
| [0057](0057-ambient-os-visual-direction.md) | Ambient OS（Aurora/Soft Glass/Futuristic Console）成为 `data-ambient` 页面的正式视觉方向 | accepted |
| [0058](0058-organization-tenancy.md) | Organization 是活动与数据的租户边界；组织成员 + 活动 capability 双层权限 | proposed |

新增 ADR 的规则：

1. 一个 ADR 只记录一个决策；不要写成方案综述。
2. 必须写清替代方案和“不选它的原因”。
3. 被替代时保留原文，追加 `Superseded by ADR-xxxx`，不删除历史。
4. 技术 Baseline 已封板：换框架/ORM/测试运行器属于新 ADR，不再重开基础方向。
