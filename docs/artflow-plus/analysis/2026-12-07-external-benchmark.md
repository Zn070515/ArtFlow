# 2026-12-07 外部项目对标调研

- **Status**: implemented（P0-1–P0-5）/ proposed（P1–P2）
- **Date**: 2026-12-07
- **Scope**: 报名/评审/控制台/上传导出/可靠性/自托管运维六个方向；不修改业务语义
- **Method**: 阅读官方文档、协议规范、仓库与帮助页；对照当前代码逐项核对。未做许可证兼容性审查，也未做性能基准测试。

## 0. 结论

1. ArtFlow 在写入路径、幂等、outbox、投影重建、上传流式落盘这些“骨架”上，比多数活动类开源项目更严格；不应为了对标而替换它们。
2. 真正可立即吸收的是**交互边界**（筛选状态、可见性语义、错误恢复）和**运维可见性**（队列积压、死信、升级自检），而不是新增业务能力。
3. 上传已经有 magic bytes 校验，但分类只看 `purpose`：混合槽位会误拒合法文件，
   未知 `purpose` 会 fail-open。这是最值得先修的正确性问题，不需要引入新依赖。
4. 断点续传是 800 MiB 场景下最有价值的体验改进，但成本最高，应先做 spike，不应与五项小改混在一个切片。

## 1. 调研对象

| 类别 | 项目/规范 | 主要参考价值 |
| --- | --- | --- |
| 会议/活动 | Indico（CERN） | 报名审核、条件字段、字段可见性 |
| 票务/活动 | pretix | 名额可用量的投影算法、候补优先级 |
| 投稿/日程 | eventyay | 投稿状态机、评论与评审分离、接收后锁定 |
| 学术评审 | OpenReview、HotCRP | 评审分配、bidding、利益冲突、轮次 |
| 教学评审 | Moodle Workshop | 五阶段状态机、关闭后公布成绩 |
| 支付/控制台 | Stripe | 幂等键语义、空状态、测试模式清单 |
| 项目管理 | Linear | 命令面板、作用域搜索、键盘操作 |
| 公共设计系统 | GOV.UK Design System | 提交时错误摘要、字段级错误 |
| 上传协议 | tus、Uppy | 断点续传、分片校验和 |
| 安全基线 | OWASP File Upload / CSV Injection | 内容嗅探、公式注入 |
| 自托管 | Immich、Cal.com | 升级/备份文档、密钥稳定性、迁移不可逆 |
| 实时 | Centrifugo | epoch + offset 的断线回放 |
| 备份 | pgBackRest | 增量链依赖、PITR 前置条件 |
| 依赖治理 | Renovate / Dependabot | digest 固定与自动更新配套 |

## 2. 分主题发现

### 2.1 报名与表单

**Indico**

- 报名表单有“Moderated”模式：提交后为 Pending，管理员 Approve/Reject 后才进入支付或确认；邀请可以“Skip moderation”。
- 字段支持条件显示（“Show if”），并且有仅管理员可见的字段类型。
- 表单按 section 组织，长表单的可见性由字段级条件控制，而不是整页开关。

**pretix**

- 名额可用量不是存储的计数器，而是从事实推导：`上限 − 已付 − 待付 − 购物车 − 占位券 − 候补人数`。
- 候补条目本身也占用名额；发出凭证后凭证继续占用，直到过期。
- 这个“可用量是投影”的原则，比“用一个 available 字段加减”更抗并发和回滚。

**对 ArtFlow 的映射**

- 已有：报名提交/审核/需补充、名单定稿与重开、问卷 release 不可变、审核意见。
- 缺口：问卷没有条件字段；没有名额/候补。两者都是功能扩张，本轮不做。
- 可立即吸收：审核意见的**可见性语义**（见 2.2）；如果未来做名额，必须用投影而不是计数器。

### 2.2 评审与发布

**eventyay**

- 投稿状态：Submitted → Accepted → Confirmed / Rejected / Withdrawn，另有 pending 状态。
- 明确区分 **comments**（自由文本，有权限者可见）与 **reviews**（结构化、只有评审权限可见、对投稿人不可见）。
- 投稿人在接收前可以修改，接收后锁定；CfP 结束后也会锁定。

**OpenReview / HotCRP**

- 评审分配前要先做 matching setup，再开放 bidding；冲突（COI）依赖完整 profile，COI 的条目在 bidding 控制台会被隐藏。
- HotCRP 支持评审轮次、冲突类型（yes/no/advisor/institutional）、批量分配与原子应用。
- 这些机制适合“投稿量大、评委多、需要回避关系”的场景；小型活动直接用评委席位 + 工作量即可。

**Moodle Workshop**

- 五个显式阶段：Setup → Submission → Assessment → Grading evaluation → Closed。
- 阶段切换有不可逆的约束；成绩在关闭阶段才对参与者公布。
- “现在处于哪个阶段、下一步是什么”是界面的一等公民。

**对 ArtFlow 的映射**

- 已有：评委席位、评分事实、排名、结果核定与发布、名单定稿/重开、模式隔离。
- 真实问题：`reviewNote` 会通过报名详情返回，并在参与者表单里显示为“审核意见：…”。
  组织者很可能把它当成内部备注写，造成对参与者的事实性泄露。
  `plus/packages/runtime/src/registration-read-service.ts` 的 `getRegistrationDetail`
  返回 `reviewNote`，`plus/apps/web/src/components/form/RegistrationForm.tsx:252`
  直接展示。
- 可立即吸收：先把输入标签改成“审核意见（参与者可见）”，并在列表表头标注；
  内部备注字段等真实需求出现再加，不先做 schema 变更。
- 阶段指示：可在 Ops/Workspace 增加一条只读阶段条（报名 → 审核 → 定稿 → 排期 →
  评分 → 发布），不改状态机。

### 2.3 控制台交互

**Linear**

- `Cmd/Ctrl+K` 打开命令菜单，`/` 打开搜索，`?` 打开快捷键帮助。
- 搜索支持作用域前缀（issue/project/user/team/label/document），`@` 可以自动套用筛选。
- 列表支持 `J/K` 移动焦点、`X` 选择；命令面板是导航与操作的统一入口。

**Stripe**

- 空状态要解释“为什么为空”，并给出与标题呼应的下一步动作；过滤后的空状态与首次空状态分开。
- 测试模式提供看起来真实的数据，配合持续存在的激活清单；清单按真实事件勾选，不按页面访问勾选。

**GOV.UK**

- 提交失败时在页面顶部放错误摘要，焦点移到摘要，每条错误链接到对应字段；
  字段旁同时显示同样的错误文案。
- 不要在 blur 或输入中途校验（字符计数等有研究支持的除外）。

**对 ArtFlow 的映射**

- 已有：EmptyState/ErrorState、状态计数、风险看板、`aria-live`、首错聚焦与滚动
  （`RegistrationForm.tsx:166-176`）。
- 缺口一：Workspace 的搜索、状态、页码都在 `useState`
  （`plus/apps/web/src/routes/workspace.tsx:54-58`），刷新、后退、分享都会丢。
- 已补：`Cmd/Ctrl+K` 命令面板，覆盖工作区跳转、新建活动与活动搜索
  （`plus/apps/web/src/components/shell/CommandPalette.tsx`）；活动列表复用
  `/api/activities?limit=500`，暂不接独立后端搜索。
- 已补：提交时校验全部必填项，顶部错误摘要列出每一条并链接到字段；字段旁
  显示同一文案，焦点落在摘要（`RegistrationForm.tsx`）。
- 已补：Ops 的搜索、状态、仅风险与页码也写入 URL；刷新、后退和分享链接保持
  同一筛选（`plus/apps/web/src/routes/ops.tsx`）。

### 2.4 上传与媒体

**OWASP File Upload Cheat Sheet**

- `Content-Type` 由用户提供，极易伪造；只能作为快速提示，必须配合文件签名（magic bytes）。
- 扩展名允许清单、服务端生成文件名、存储放在 webroot 之外、下载加 `nosniff` 与
  `Content-Disposition`。
- 解码/重编码、文档解析、病毒扫描属于纵深防御，不是单一银弹。

**tus / Uppy**

- tus 是 HTTP 断点续传协议：`HEAD` 查询 offset、`PATCH` 追加分片、`OPTIONS`
  声明扩展。
- Checksum 扩展：`Upload-Checksum`，不匹配返回 `460 Checksum Mismatch`，
  该分片丢弃且 offset 不前进。
- Uppy 的 tus 插件提供重试退避、并发上限、自定义鉴权头；大文件场景默认推荐。

**ffprobe**

- `ffprobe -v quiet -print_format json -show_format -show_streams` 可拿到时长、
  码率、编码、分辨率、声道数。
- 适合在“审核前”做客观校验（时长上限、是否纯音频、分辨率下限），但需要
  ffmpeg 进入镜像，体积和攻击面都会增加。

**对 ArtFlow 的映射**

- 已有：浏览器 XHR 进度、失败重试提示、服务端流式落盘
  （`plus/apps/api/src/http/upload.ts:20`）、800 MiB 上限、下载 Range
  （`plus/apps/api/src/routes/registration.ts:284`）。
- 现有校验：`attachMaterialContent` 会读取 64 字节文件头，按 `purpose` 推导
  audio/video/image/document 并校验签名（`plus/packages/runtime/src/material-service.ts:139`）。
  缺口：分类只看 `purpose`，不看槽位的 `accepts`；混合槽位（例如
  `accepts: [".mp4", ".jpg", ".png"]` 但 `purpose: "video"`）会拒绝合法图片；
  未知 purpose 在 `matchesPurpose` 末尾直接返回 `true`，属于 fail-open。
- 缺口二：断线后只能重新选择文件从头传；800 MiB 家庭网络下这是真实痛点。
- 缺口三：没有媒体元数据校验；错误类型要到人工审核才发现。

### 2.5 可靠性与事件

**Stripe 幂等键**

- 客户端生成高熵 key；服务端保存首次执行的 status + body；参数不一致返回
  `idempotency_error`；v1 key 约 24 小时后清理。
- 失败响应也会被保存，重试得到同样的失败，而不是重新执行。

**Transactional Outbox / SKIP LOCKED**

- 轮询发布者用 cursor 推进，至少一次投递，消费者必须幂等。
- 多实例争抢同一张表时用 `SELECT ... FOR UPDATE SKIP LOCKED`；claim 事务要短，
  用 lease + fencing generation 处理崩溃 worker。
- 作业表的 autovacuum 压力是规模上限信号，不是代码 bug。

**Centrifugo**

- 每个 publication 有递增 `offset` 和流 `epoch`；重连时带 last epoch/offset，
  服务端回放缺失消息；超出 history 窗口则 `recovered: false`，客户端必须重新拉全量。

**Parallel Change（Expand–Migrate–Contract）**

- 不兼容变更分三步：先加新旧两套，再迁移调用方，最后删除旧路径。
- 数据库、API、部署都适用；关键是每一步都可单独发布和回滚。

**对 ArtFlow 的映射**

- 已有且做得好：`claimCommand` 保存 `payload_hash`、actor、结果与 HTTP 状态，
  参数不一致抛 `COMMAND_ID_CONFLICT`（`plus/packages/db/src/command-receipt.ts:44-93`）。
- 已有且做得好：outbox 分区用事务级 advisory lock，claim 用
  `FOR UPDATE SKIP LOCKED`（`plus/packages/db/src/outbox.ts:208-232`）。
- 已有且做得好：实时是“整快照 + seq”，重连订阅即拿到最新状态
  （`plus/packages/realtime/src/server/hub.ts:117-149`），不需要照搬 Centrifugo
  的增量回放。
- 缺口一：`command_receipt` 没有保留策略，会随命令数单调增长；Stripe 的 24h
  不能直接照搬（我们可能需要更长的重试窗口），但应有明确上限。
- 缺口二：outbox 是投影重建的事件源，已发布行不能随意删除；需要的是归档/分区
  策略，而不是简单清理。
- 缺口三：`/api/operations/outbox` 已暴露待发布数量，但没有全局死信数、
  最老事件年龄、阻塞投影计数，也没有对应的 Prometheus gauge。

### 2.6 自托管运维

**Immich**

- 升级：`docker compose pull && docker compose up -d`；先读 release notes，
  降级不受支持。
- 备份：数据库备份与应用数据分开；先备数据库再备文件系统（除非停容器）。
- 升级前记录版本、digest、挂载点；迁移通常不可逆，回滚靠备份。

**Cal.com**

- 社区 Docker 仓库（非官方支持，现已归档）；升级流程同样是 pull + up。
- 明确警告：`CALENDSO_ENCRYPTION_KEY`、`NEXTAUTH_SECRET`、`NEXTAUTH_URL`
  不能在升级时重新生成，否则 OAuth/会话静默失效。
- Prisma 迁移不可逆，升级前必须 `pg_dump`。

**pgBackRest**

- 增量备份依赖链：恢复一个增量需要它之前的 differential/full 全部有效。
- 支持 delta restore（校验和比较后只恢复变化文件）和 PITR（time/xid/lsn/name）。

**Renovate / Dependabot**

- digest 固定的价值必须与自动更新配套；只固定不更新会退化成长期未打补丁。
- `config:best-practices` 同时启用 `docker:pinDigests` 与 GitHub Actions digest 固定。

**对 ArtFlow 的映射**

- 已有：镜像 `@sha256` 固定；Dependabot 覆盖 npm/docker/nuget/actions；
  `scripts/backup_plus.sh` 与 `scripts/restore_plus_verify.sh`；`/healthz`、
  `/readyz`；token 保护的 `/metrics`；备份恢复演练记录。
- 缺口一：`/metrics` 只有 HTTP 计数、延迟和进程内存
  （`plus/apps/api/src/http/metrics.ts`），没有业务队列指标。
- 缺口二：没有一键诊断脚本；排障仍需人工逐项检查。
- 缺口三：没有面向升级的检查清单（密钥是否齐全、备份是否新鲜、迁移是否可逆）。

## 3. 差距清单

| 编号 | 现状 | 差距 | 证据 | 优先级 |
| --- | --- | --- | --- | --- |
| G1 | 已有按 purpose 的 magic bytes 校验 | 分类忽略 `accepts`；混合槽位误拒；未知 purpose fail-open | `plus/packages/runtime/src/material-service.ts:139` | P0 |
| G2 | CSV 首块直接输出表头 | 无 UTF-8 BOM，Excel 中文可能乱码 | `plus/packages/runtime/src/export-service.ts:477` | P0 |
| G3 | Workspace 筛选用 `useState` | 刷新/后退/分享丢状态 | `plus/apps/web/src/routes/workspace.tsx:54` | P0 |
| G4 | 审核意见会展示给参与者 | 标签未说明可见性，易被当内部备注 | `RegistrationForm.tsx:252`、`ReviewPanel.tsx:43` | P0 |
| G5 | outbox 有重试/死信/重建，待发布数量可见 | 缺全局死信/最老年龄/阻塞投影指标；无 doctor | `plus/apps/api/src/routes/system.ts` | P0 |
| G6 | `Cmd/Ctrl+K` 命令面板已落地 | 导航与活动搜索统一入口 | `plus/apps/web/src/components/shell/CommandPalette.tsx` | 已完成 |
| G7 | 上传失败后需重选文件 | 无断点续传 | `RegistrationForm.tsx:197-230` | P1 |
| G8 | 全部缺失项置顶摘要，字段链接与内联错误已落地 | 错误摘要 + 焦点管理 | `RegistrationForm.tsx` | 已完成 |
| G9 | 有定稿/重开/发布 | 阶段感弱，缺只读阶段条 | Ops/Workspace | P1 |
| G10 | `command_receipt` 无限增长 | 无保留/归档策略 | `plus/packages/db/src/command-receipt.ts` | P1 |
| G11 | 已发布 outbox 行保留用于重建 | 无归档/分区策略 | `plus/packages/db/src/outbox.ts` | P2 |
| G12 | 无名额/候补/条件字段/COI | 功能缺口 | — | 暂不做 |

## 4. 建议实施

### 4.1 P0：五项小改（已实施）

#### P0-1 上传内容分类改由槽位 `accepts` 推导

- 现状：签名校验已经存在，但类别只由 `purpose` 决定；混合槽位会误拒，
  未知 purpose 会 fail-open。
- 做法：定义 `audio/video/image/document` 四个类别，并为常见扩展名建立映射；
  一个槽位允许的类别集合由其 `accepts` 推导（`purpose` 只作为兜底）。
  文件头必须匹配集合中的至少一个类别；集合为空或无法推导时拒绝，不再默认放行。
- 注意：docx/xlsx/pptx 是 ZIP 容器，统一归入 document；doc/xls/ppt 是 OLE
  （`D0 CF 11 E0`），也要覆盖；`.mp4/.mov/.m4a` 都含 `ftyp`，允许跨 audio/video
  槽位由 `accepts` 决定；SVG 不属于 image 允许签名，继续拒绝。
- 验收：`purpose: "video"` + `accepts: [".mp4", ".jpg", ".png"]` 的槽位可以上传
  JPEG；未知 purpose + 标准扩展名仍按扩展名分类；未知扩展名 + 未知 purpose
  被拒绝；伪造 `.mp3`（内容为 ZIP）仍被拒绝；拒绝后临时文件被删除。
- 测试：在 `plus/packages/runtime/test/` 增加纯函数用例，覆盖每个类别、混合槽位、
  未知 purpose 与 fail-closed；保留 `plus/apps/api/test/upload.test.ts` 的流式边界用例。
- 风险：行为收紧可能影响自定义问卷。上线前用现有 pack 与活动定义做一次扫描，
  确认所有 `purpose` 都能由 `accepts` 或已知类别映射覆盖。

#### P0-2 CSV 加 UTF-8 BOM

- 做法：`lines()` 的第一个 yield 改为 `﻿${headers...}`。
- 验收：响应体第一块以 BOM 开头；CSV 解析测试仍通过；审计行数不变。
- 测试：`plus/apps/api/test/exports.test.ts` 断言首块与中文内容；手工用 Windows
  Excel 双击打开验证一次。
- 风险：极低；某些程序会把 BOM 当内容，需确认导入方。

#### P0-3 筛选状态写进 URL

- 做法：`/workspace` 增加 `validateSearch`（`q`、`status`、`page`）；搜索输入仍
  本地防抖，防抖后再 `navigate({ replace: true })`；翻页与状态切换直接改 URL。
- 验收：刷新、后退、复制链接都能恢复筛选；非法 page 归一到 1；空搜索不产生
  `?q=`。
- 测试：`workspace.test.tsx` 增加 `useSearch`/`useNavigate` 断言；E2E 增加
  “筛选后刷新仍保持”。
- 风险：URL 抖动；用 `replace` 且只在防抖后写入。

#### P0-4 审核意见可见性标注

- 做法：`ReviewPanel` 的标签改为“审核意见（参与者可见）”；`MaterialsReviewPanel`
  同理确认材料意见的可见性；`RegistrationTable` 表头加“（参与者可见）”。
- 验收：组织者输入前就能看到可见性；参与者端展示不变。
- 测试：组件测试断言标签；不涉及 API。
- 风险：极低。真正的内部备注字段留到有需求时再加。

#### P0-5 队列指标 + doctor

- 做法：扩展现有 `/api/operations/outbox`，返回
  `pendingCount`、`oldestPendingAgeSeconds`、`deadLetterCount`、
  `blockedProjectionCount`；`/metrics` 增加同名 gauge。新增
  `scripts/doctor_plus.sh` 检查数据库连通、磁盘余量、临时上传目录、备份年龄、
  队列积压与阻塞投影。
- 验收：模拟积压/死信时数字变化；doctor 在正常与故障环境分别给出明确结论。
- 测试：API 测试用固定数据断言计数；shell 用 `bash -n` 与一次本地运行。
- 风险：查询频率；按需读取或缓存 10-30 秒，避免每个 `/metrics` 抓取都扫 outbox。

### 4.2 P1：试点（需要设计与 spike）

| 项 | 做法 | 成本 | 前置条件 |
| --- | --- | --- | --- |
| 命令面板 | `Cmd/Ctrl+K` 导航 + 活动搜索（客户端过滤），已落地 | M | 已完成 |
| 断点续传 | tus 子集 + `tus-js-client`；服务端、参与者客户端、清扫与指标均已落地（迁移 0054、契约测试、刷新续传 E2E），见 [spike](../specs/2026-12-07-resumable-material-upload.md) | L | 已完成 |
| 错误摘要 | GOV.UK 模式，置顶列表 + 字段链接 + 聚焦，已落地 | S | 已完成 |
| 阶段指示条 | 只读阶段条，不改状态机 | M | 明确阶段映射 |
| 回执保留 | 90 天清理已完成 receipt，保留 audit | S | 明确重试窗口 |

### 4.3 P2：观察，不排期

- 条件问卷字段、名额/候补、评委 bidding/COI：功能扩张，等真实需求。
- outbox 归档/分区：等事件量或备份时长成为问题。
- pgBackRest PITR：等 RPO 要求从“小时级”收紧到“分钟级”。
- OpenTelemetry 全链路：先补队列指标，再评估 trace。

## 5. 明确不抄

| 方案 | 不抄的理由 |
| --- | --- |
| Kafka / Debezium / Temporal | 单机 PostgreSQL 的 outbox + advisory lock 已满足当前可靠性；引入会显著扩大运维面 |
| Centrifugo 增量回放 | ArtFlow 实时是整快照 + seq，重连即恢复；增量回放会增加状态与测试成本 |
| pretix 完整候补/凭证体系 | 当前没有名额模型；先做会变成功能扩张 |
| OpenReview 式 bidding/COI | 需要评审池、profile 与冲突数据；小型活动用评委席位足够 |
| pgBackRest 全量替换现有备份 | 现有 dump + restore verify 已覆盖 RPO；PITR 是规模上来后的选项 |

## 6. 已经对齐或领先的点

- 单写路径：receipt + audit + fact + outbox 同事务；replay 先于校验。
- 幂等：`payload_hash` + actor 校验 + 结果回放，语义接近 Stripe。
- outbox：事务级 advisory lock + `FOR UPDATE SKIP LOCKED` + 投影重建。
- CSV 公式注入：`cell()` 对 `= + - @` 等前导字符加 `'`，DOCX/XLSX 使用文本单元格。
- 下载：Range、`nosniff`、CSP、`frame-ancestors`；导出有完成审计。
- 实时：整快照 + seq + 背压检查，避免 delta 丢失。
- 备份：真实恢复演练与校验脚本；镜像 digest 固定；Dependabot 覆盖 docker。
- 上传：流式落盘，内存不随 800 MiB 增长；已有按 `purpose` 的文件头签名校验。

## 7. 验证

文档变更后运行：

```powershell
pwsh -NoProfile -File scripts/check_docs.ps1
```

实施 P0 时按项运行：

- `pnpm -C plus --filter @artflow-plus/api test`
- `pnpm -C plus --filter @artflow-plus/web test`
- `pnpm -C plus --filter @artflow-plus/runtime test`
- `pnpm -C plus run check`
- 相关 E2E：`workspace`、`registration`、`exports`

每一项必须先证明红再证明绿；不能只用“测试通过”作为完成证据。

## 8. 来源

- Indico 报名配置：<https://raw.githubusercontent.com/indico/indico-user-docs/master/docs/conferences/registration_config.md>
- Indico 条件字段：<https://conf.unog.ch/indico-help/en/documentation/add-a-conditional-field-on-a-registration-form>
- eventyay Sessions and proposals：<https://github.com/fossasia/eventyay/blob/c65c09096cd3a46a4a9ecbbc9434342bee771f35/doc/user-guide/talks-and-schedules/sessions.rst>
- OpenReview workflow：<https://docs.openreview.net:8443/workflows/conferences>
- HotCRP bulk assign：<https://isca2022.hotcrp.com/help/bulkassign>
- pretix concepts：<https://docs.pretix.eu/dev/development/concepts.html>
- pretix waiting list：<https://docs.pretix.eu/dev/api/resources/waitinglist.html>
- Moodle Workshop：<https://docs.moodle.org/500/en/mod/workshop/view>
- Stripe idempotent requests：<https://docs.stripe.com/api/idempotent_requests>
- Stripe empty states：<https://docs.stripe.com/stripe-apps/patterns/empty-state>
- Linear search / command menu：<https://linear.app/docs/search>
- GOV.UK error summary：<https://design-system.service.gov.uk/components/error-summary/>
- GOV.UK validation pattern：<https://design-system.service.gov.uk/patterns/validation/>
- tus protocol：<https://tus.io/protocols/resumable-upload>
- Uppy tus：<https://uppy.io/docs/tus>
- OWASP File Upload Cheat Sheet：<https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html>
- OWASP CSV Injection：<https://wstg.owasp.org/latest/4-Web_Application_Security_Testing/07-Injection/21-CSV_Injection/>
- OWASP Transactional Outbox（microservices.io）：<https://microservices.io/patterns/data/transactional-outbox.html>
- SKIP LOCKED 队列实践：<https://www.prisma.io/blog/you-dont-need-a-job-queue-postgres-already-has-skip-locked>
- Centrifugo history and recovery：<https://centrifugal.dev/docs/server/history_and_recovery>
- Immich backup：<https://docs.immich.app/administration/backup-and-restore/>
- Immich upgrading：<https://docs.immich.app/install/upgrading/>
- Cal.com Docker（社区维护，已归档）：<https://github.com/calcom/docker>
- pgBackRest：<https://pgbackrest.org/>
- Renovate presets：<https://docs.renovatebot.com/presets-config/>
- Martin Fowler Parallel Change：<https://martinfowler.com/bliki/ParallelChange.html>
- W3C APG sortable table：<https://w3c.github.io/wai-website/ARIA/apg/patterns/table/examples/sortable-table/>

### 来源限制

- Cal.com 的 Docker 仓库为社区维护且已归档，相关升级警告来自其 README 与第三方指南，不代表官方承诺。
- Moodle Workshop、Indico、pretix 的行为来自各自官方文档；具体版本差异未逐一验证。
- OWASP 明确说明不存在对所有表格软件都安全的通用 CSV 净化方案；本文只采用其中“前导危险字符”与“共享导出函数”的共识，并对实际 Excel 做手工验证。
