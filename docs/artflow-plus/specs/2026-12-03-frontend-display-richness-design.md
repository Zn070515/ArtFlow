# 前端展示丰富化设计（展示基础层 + 公开面 + Console）

- **Status**: accepted
- **Date**: 2026-12-03
- **相关**: [GOAL.md](../../../GOAL.md)、[ADR-0034](../../architecture/adr/0034-portal-console-shell-split.md)、[ADR-0055](../../architecture/adr/0055-cross-module-seams.md)、[development-baseline.md](../../development-baseline.md)

## 1. 目标

在不改变权威写路径的前提下，把 ArtFlow-Plus 的前端从“功能齐全”提升为“展示力强”：

1. 建立一套可复用的展示原语：数据可视化、媒体版式、动效、数据卡片。
2. 丰富公开面与现场展示：活动主页、赛果、节目单、大屏、手卡、电子票、文章、嵌入卡片。
3. 丰富 Studio / Ops / Live：运营仪表盘、风险热力图、报名漏斗、材料完成度、排期负载、现场节奏、评委就绪。
4. 增加交互深度：可下钻的数据块、URL 状态、键盘导航、完整空态/错误态。
5. 展示只消费现有权威读面；不复制 selector，不在客户端重算正式结果，不引入第二套业务系统。

本设计承接 2026-12-03 已完成的密码找回路由修复；该修复独立提交，不属于本设计范围。

## 2. 非目标

- 视频转码、缩略图服务、海报自动生成；
- 富文本/Markdown 编辑器与文章正文图片上传；
- 新的实时协议、跨实例 WebSocket 广播；
- 地图、3D 场景、复杂动画编排；
- 引入完整图表库（Recharts/visx）或状态管理库；
- 改写任何命令、事实、投影或发布路径；
- 为展示新增数据库表，或把展示逻辑写进权威服务。

## 3. 现状与问题

- 展示层以“能看见”为主：公开页是信息区块堆叠，Ops 以表格和计数卡为主，图表、趋势、仪式感都缺。
- `ActivityAnalyticsCard` 只有六项计数与文字注意项；没有可下钻的数据视图。
- 公开面已具备完整数据（主页聚合、赛果、节目单、大屏、手卡、打印包、电子票），但版面表现力不足。
- 前端没有图表库，也没有统一的图表色板、动效 token、媒体版式。
- 材料预览只有原生播放器；文档只能下载；没有海报/画廊语义。
- 大量的空态、错误态、加载态是各页各自实现，缺少统一展示原语。

## 4. 总体架构

三层，自上而下：

```text
页面组合层
  routes/* + components/{portal,ops,live,studio,me}
      │ 组合展示原语与数据 hooks
展示原语层（新增）
  components/display/* + styles/display.css
      │ 纯展示、无业务查询、无权限判断
数据层
  现有 API（默认零后端改动）
```

约束：

- `components/display/*` 不导入 `api/*`、不读路由参数、不做权限判断；只接收已准备好的数据。
- 页面通过 TanStack Query 获取数据，再把数据传给展示原语；不在展示原语里发请求。
- 数据图形用 SVG；构成条、时间轴、排名等用语义化 HTML；只新增 `d3-scale`、`d3-shape` 及其类型作为轻量工具。
- 动效用 CSS transition / Web Animations API；不引入动效库。
- 继续沿用 `paper` / `graphite` / `afterglow` 三套主题，不新建视觉体系。
- 不新增全局状态库；标签、筛选、下钻等 URL 状态使用 TanStack Router search params。
- 默认不新增后端读模型；只有 6.2 的例外门通过后才允许只读聚合。

## 5. 展示基础层

### 5.1 Token

在 `styles/themes.css` 增加每套主题可覆盖的图表色板：

```css
--chart-1 .. --chart-6
--chart-grid
--chart-axis
--chart-positive / --chart-warning / --chart-danger
--motion-fast: 120ms
--motion-base: 220ms
--motion-slow: 420ms
--ease-standard / --ease-emphasized
```

要求：

- 图表颜色必须在三套主题下都可区分，并满足对比度；不只靠颜色表达状态，配合标签/纹理/数值。
- `prefers-reduced-motion: reduce` 下关闭位移、缩放与计数动画，只保留即时状态变化。

### 5.2 组件清单

| 组件 | 用途 | 关键约束 |
| --- | --- | --- |
| `Sparkline` | 小趋势线 | 无坐标轴；`aria-label` + 文本摘要 |
| `BarSeries` | 横向/纵向对比 | 支持空数据、负值、数值标签 |
| `StackedBar` | 状态构成 | 图例 + 每段可读文本 |
| `DonutGauge` | readiness/完成度 | 中心数值；无动画时直接显示终值 |
| `Heatmap` | 风险/负载矩阵 | 行列标签、单元 tooltip、空矩阵态 |
| `Timeline` | 节目/流程/事件 | 支持当前项高亮与滚动定位 |
| `RankBars` | 排名对比 | 名次、姓名、分数；长名字截断 |
| `Podium` | 前三名仪式感 | 桌面/移动两种布局；无结果空态 |
| `CountdownRing` | 大屏/主页倒计时 | 秒级更新；页面隐藏时暂停 |
| `StatStrip` | 活动数据条 | 2–6 项；标签 + 数值 + 可选变化 |
| `EditorialHero` | 公开页头部 | 封面、标题、状态、主操作；无封面回退 |
| `SectionHeader` | 区块标题 | 标题、说明、可选操作 |
| `DataLegend` | 图表图例 | 文本可读，不仅靠颜色 |
| `PosterImage` | 封面/海报 | 比例、懒加载、失败回退、无布局抖动 |
| `MediaPanel` | 音视频/图片容器 | 原生 controls；保留 Range 拖动 |
| `DocumentCard` | 文档材料 | 文件名、大小、受权下载 |
| `Reveal` | 滚动渐入 | IntersectionObserver；减少动效时直接显示 |
| `Stagger` | 列表错峰出现 | 仅用于非关键内容；不阻塞交互 |
| `CountUp` | 数字增长 | 减少动效时显示终值 |
| `StatusPulse` | 进行中/告警脉冲 | 不用于错误唯一表达 |

### 5.3 媒体

- `PosterImage` 统一 `aspect-ratio`、`loading="lazy"`、`decoding="async"`、错误回退首字母/图案。
- `MediaPanel` 复用现有 `MaterialPreview` 的 Range 能力；只增强容器、海报与说明，不改变受权内容路由。
- `DocumentCard` 只提供元数据与受权下载链接，不内嵌文档内容。
- 公开页没有缩略图服务，继续使用原图；通过尺寸与懒加载控制成本。

### 5.4 无障碍

- 每个图表必须有可读的 `aria-label` 或 `role="img"` 文本摘要。
- 数据不只用颜色表达；热力图/排名图提供文本列表回退。
- 动效尊重 `prefers-reduced-motion`；自动播放不引入。
- 新增交互必须可键盘完成，焦点可见。

## 6. 数据面：默认零后端改动

### 6.1 默认路径

M1–M4 默认不改后端：不新增表、列、路由或读模型，不改 contracts、Consumer Graph、迁移或权限。展示数据来自现有、已按权限分级的端点：

| 展示需求 | 现有来源 | 权限口径 |
| --- | --- | --- |
| 报名漏斗、材料完成度、比赛/投票/发布/归档计数 | `GET /api/activities/:id/operations/analytics` | `analytics` |
| 风险热力图 | `GET /api/operations/risks` | `analytics` |
| readiness / 任务 | `GET /api/activities/:id/tasks`、`GET /api/activities/:id/readiness` | `tasks` |
| 排期负载 | `GET /api/activities/:id/schedule` | `schedule` |
| 签到 | `GET /api/activities/:id/attendance` | `attendance` |
| 事故脉冲 | `GET /api/activities/:id/incidents` | `incident` |
| 现场节奏 / 评分进度 | `GET /api/activities/:id/live` 及其轮次读面 | 服务内权限 |
| 公开面统计、节目、赛果、文章 | 现有 `/api/public/*` 端点 | 公开 + 限流 |

规则：

- Ops 页面只组合当前 actor 有权读取的端点；某个端点 403 时隐藏对应卡片，不拖垮整页。
- 客户端聚合只是展示计算：不写库、不产生新权威事实、不重算正式排名/晋级/选票。
- 如果某个图表无法从现有响应推导，先记录“缺哪个字段、为什么前端无法推导”，再走 6.2 例外门。

### 6.2 例外门：只在必要时新增只读聚合

允许新增只读聚合，但必须同时满足：

1. 只扩展现有端点或新增只读端点；不新增表/列；不进入命令、事件、outbox、audit、receipt。
2. 权限 envelope 不变：新字段只能在 `ACTIVITY_ANALYTICS_READ_PERMISSIONS` 已有权限内；**不得**把 `tasks`、`schedule`、`attendance`、`incidents` 等有独立读权限的域并入 analytics。
3. 不复制公开 selector；公开面继续消费现有公开响应。
4. 契约、Consumer Graph、真实 PostgreSQL 测试同步；新增消费者边必须显式声明。
5. 若查询需要索引，只加索引迁移，重新生成 `schema.snapshot.json` 与 `types.ts`，并通过 `schema:check`；不改列语义。
6. 例外必须在实施前写入 spec/ADR，不能顺手加字段。

### 6.3 权限与隐私

- 展示只消费聚合计数；不得返回或展示姓名、邮箱、电话、报名答案、审核备注、事故描述、内部 id、token。
- 公开参与者计数必须遵守 `participantsVisible`；未开启时不显示人数。
- 公开赛果只来自 `active + confirmed + 非 stale` 的正式发布；不展示未确认候选。
- 投票页不展示实时票数或排名；观众端只展示自己的提交状态。
- analytics 403 时只显示无权限说明，不泄露任何计数。

### 6.4 模式口径

- 现有 `operations/analytics` 的计数是活动级口径，可能包含多个 mode；UI 必须标注“全部模式”，**不得**把它写成“正式”。
- 需要正式口径时，使用本身带 mode 的端点（如 `schedule`、`attendance`、`live`）或正式发布快照。
- `competition_round` / `performance` 本身没有 mode 列；不要为它们伪造“正式/彩排”拆分。
- 正式展示只读 formal；切换 mode 只影响读取，不写数据库。
- 聚合与投影不是权威；页面必须能从 HTTP 恢复，不依赖实时推送。

### 6.5 缓存与轮询

- 公开读继续匿名、限流、`cache-control: no-store`；展示层不改变缓存语义。
- TanStack Query key 必须包含 activity 与 mode；命令成功后失效对应 analytics/readiness 查询。
- 轮询不高于页面现有节奏；页面隐藏时暂停，恢复可见时立即刷新一次。
- 不新增高频公开请求；倒计时、进度动画在客户端完成，不轮询服务端。

## 7. 公开面与现场展示

| 页面 | 增强内容 |
| --- | --- |
| 活动主页 `/e/:publicCode` | `EditorialHero`、进行中状态、`CountdownRing`、`StatStrip`、节目 `Timeline`、赛果仪式区块、FAQ、分享；`Reveal` 渐入 |
| 赛果 `/results/:publicCode` | `Podium`、`RankBars`、赛段切换、奖项卡、分享；空赛果与未确认状态明确 |
| 节目单 `/program/:publicCode` | 时间轴/泳道、当前项高亮、打印版式；主持人可切换大字 |
| 大屏 `/screen/:publicCode` | 广播式版面、`CountdownRing`、当前/下一个、赛果滚动条、公告、二维码；平滑切换，减少闪烁 |
| 主持手卡 `/host-card/:publicCode` | 带时长的 cue sheet、当前进度、下一项、赛果速览 |
| 电子票 `/t` | 活动品牌、票状态、二维码、加入日历；状态变化用 `StatusPulse` |
| 文章 `/articles/:slug` | 封面 `EditorialHero`、阅读版式、日期/作者；正文保持纯文本 |
| 嵌入 `/embed/:publicCode` | 更完整的 Now/Next 与赛果摘要，保持紧凑与无导航 |

所有公开页的权威与隐私规则：

- 赛果的名次、分数、并列与奖项只显示服务端已确认快照；**禁止**在前端按分数重排、破平、晋级或计算获奖。
- 节目单与当前节目只读正式 release；未发布时保持 404/空态，不用草稿推断。
- 参与者目录与人数遵守 `participantsVisible`；不显示内部 id、联系方式或报名答案。
- 投票页不显示实时票数、百分比或领先者；只显示场次状态与自己的提交。
- 倒计时是展示，不是权威：基于客户端时间，允许设备时钟偏差；不得用倒计时门控报名、投票或发布。
- 保留现有轮询节奏；不新增 WebSocket 依赖。
- 空态、错误态、加载态使用统一展示原语。

## 8. Ops / Studio / Live

### 8.1 Ops 总览 `/ops`

- 风险热力图：按活动/严重度聚合现有 `/api/operations/risks`。
- readiness 环：任务、材料、名单、排期四类完成度，分别来自 `tasks/readiness`、analytics、`schedule`。
- 报名漏斗：`registration.byStatus`（标注“全部模式”）。
- 材料完成度：`materialChecks.byStatus` 与 `requiredNotApproved`。
- 排期负载：`/schedule` 的当前 mode 条目，按 slot 分组。
- 现场节奏与事故脉冲：`/live` 与 `/incidents`。
- 待处理清单：可下钻到活动页对应卡片。
- 任一来源 403 时隐藏对应卡片；不把不同权限域的数据拼进一个 analytics 响应。

### 8.2 Ops 活动页 `/ops/:activityId`

- 顶部数据仪表头：活动状态、readiness、关键计数、下一动作。
- 标签面板：报名、材料、现场、资源、风险；标签状态写入 URL。
- 表格保留现有操作，增加吸顶表头、筛选结果计数、空态引导。
- 不改变任何命令按钮的权限与确认流程。

### 8.3 Studio `/studio/:activityId`

- 能力组合图：启用能力与依赖关系。
- 诊断严重度图：编译诊断按 ERROR/WARNING/REVIEW/INFO 汇总。
- readiness 检查列表：可定位到对应编辑器。
- 仍以结构化编辑器为主，图表只做导航与概览。

### 8.4 Live `/live/:activityId`

- 节奏时钟：当前节目/轮次进度。
- 评分进度：评委提交数与就绪网格。
- 轮次时间轴：已锁/进行中/待准备。
- 事故脉冲：未解决事故摘要，点击进入事故卡。
- 保留现有实时订阅与 5 秒轮询兜底；图表不是权威，操作仍走现有命令。

## 9. 交互深度

- 标签、筛选、mode、下钻目标写入 URL search params；参数必须有默认值与校验，刷新/前进后退可恢复。
- 输入类筛选使用 `replace`，避免每个按键都写历史；有意义的导航使用 `push`。
- 键盘：Tab 顺序、Escape 关闭浮层、方向键在时间轴/排名列表中移动；切换标签后焦点落到面板标题。
- 表格：吸顶表头、结果计数、清除筛选、分页保持现有服务端/客户端策略。
- 图表：点击数据点可下钻到对应列表；无数据时给出下一步操作。
- 不引入乐观写入；所有操作仍走现有命令与错误映射。

## 10. 错误、空态、性能与前端常见问题防护

### 10.1 数据请求与竞态

- 所有查询透传 `AbortSignal`；组件卸载/参数变化时取消请求，忽略过期响应。
- 查询 key 包含 activity、mode、筛选参数；同一数据不在多个组件重复轮询。
- 定时器、IntersectionObserver、ResizeObserver、WebSocket 订阅必须在 cleanup 中释放。
- 4xx 不自动重试；5xx/网络错误才允许有限重试与退避。
- 页面隐藏时暂停轮询与动画；恢复可见时只刷新一次。

### 10.2 渲染与性能

- 秒级时钟、倒计时、进度条隔离在独立组件，避免整页每秒重渲染。
- 图表数据在传入原语前 memo 化；SVG 节点数量设上限，超出时聚合或截断。
- 首屏以下的图表/媒体组件按需加载；展示原语可 code-split。
- 固定图片比例与尺寸，避免 CLS；列表超过阈值时只渲染前 N 项或虚拟化。
- 动画优先 transform/opacity；避免布局抖动与长时间主线程任务。
- 检查包体积；`d3-scale`/`d3-shape` 必须可 tree-shake，超预算则手写比例尺。

### 10.3 可访问性

- 图表提供文本摘要或数据表回退；热力图/排名提供可读列表。
- 当前项使用 `aria-current`；Now/Next 变化使用礼貌级 live region，避免每秒播报。
- 对话框/抽屉焦点陷阱与关闭后焦点归还；标签切换后焦点管理。
- 对比度覆盖三套主题；支持 `forced-colors`；触控目标不小于 44px。
- 减少动效下所有动画立即到终态；不以动画作为唯一状态表达。

### 10.4 时间与格式

- 日期/时间统一走 `Intl`；显示时区明确，避免 DST 边界错误。
- 后端时间戳原样展示；不把客户端时间写回服务端。
- 相对时间（“3 分钟前”）定期刷新但不高频重渲染。
- 数字/百分比/名次格式集中在一个 format helper，不在页面散落拼接。

### 10.5 安全

- 不使用 `dangerouslySetInnerHTML`；文章正文按纯文本渲染。
- 不在 URL 放 token；密码重置 token 读取后立即从地址栏清除（现有实现已如此）。
- URL search params 必须校验类型与范围；非法值回退默认，不直接拼进查询。
- 展示不引入内部 id、邮箱、电话、答案或审核备注。

### 10.6 兼容、打印与大屏

- `IntersectionObserver`、Web Animations API 不可用时退化为直接显示。
- 打印版式显式设置背景、分页与黑白可读性；二维码打印保持足够尺寸与对比度。
- 大屏覆盖 16:9 与超宽屏；移动端不横向滚动，关键操作保持可达。

### 10.7 错误、空态与加载

- 统一 `EmptyState` / `ErrorState` / `PendingState` 展示原语；页面只提供文案与下一步。
- 面板级错误边界：一个图表失败不影响活动标题、导航与其他面板。
- 区分“没有数据”和“数据为 0”；不显示误导性的零值图。
- stale 数据必须标注；提供重试与恢复入口。

## 11. Test architecture

### 11.1 Contracts / capabilities touched

- 默认不修改 contracts、capability、命令、事件、outbox、receipt、audit 或发布路径。
- 只有 6.2 例外门通过时才扩展只读契约；扩展必须向后兼容，旧客户端忽略未知字段。
- 不新增 capability，不改 capability compiler。

### 11.2 Consumers / read models affected

- 默认路径只新增前端消费者：`ActivityAnalyticsCard`、Workspace、Ops 总览、Ops 活动页、Studio readiness、公开面。
- 只读聚合（若例外通过）才影响 `analytics-service` 与 `ActivityAnalyticsResponseSchema`。
- 公开面继续消费既有公开读端点，不新增公开消费者。
- 例外新增数据域时，Consumer Graph 必须显式声明；默认路径 `graph:check` 不应出现新未解析边。

### 11.3 Lifecycle edges / terminal guards / mode isolation

- 本设计只读，不新增生命周期边或终态写保护。
- analytics 是活动级口径；UI 必须标注“全部模式”，不得伪装成 formal。mode 视图走带 mode 的端点。
- `competition_round` / `performance` 没有 mode 列；测试不得假设存在 formal 拆分。
- 活动 `draft/closed/archived` 的读取边界沿用现有权限与 404 语义。
- 投影 stale 时页面显示 stale 提示，仍以 HTTP 当前读为准。

### 11.4 Adapters

- 不新增契约 harness adapter；本设计没有 capability 生命周期。
- 例外只读聚合使用真实 PostgreSQL 的运行时测试，不 mock repository。
- 展示原语使用组件单测；页面使用现有路由测试工具。

### 11.5 Fault and recovery cases

- 单个端点 500/超时：保留活动标题与导航，对应面板显示错误与重试，其他面板不受影响。
- 单个端点 403：隐藏该面板，不泄露计数，不把整页判为失败。
- 空数据：新活动、无节目、无赛果、无任务、无排期、无签到、无事故。
- 请求竞态：快速切换活动/标签时旧响应不得覆盖新状态；卸载后不得 setState。
- 大屏/主页断网：保留最后成功数据并显示 stale/重连提示，恢复后 HTTP 刷新。
- 时钟偏差：倒计时偏差不影响任何操作；日期显示时区正确。
- 减少动效：所有动画在 `prefers-reduced-motion` 下可立即到达终态。
- 打印/大屏：关键内容不被裁切，分页与黑白对比可读。

### 11.6 Why existing tests are insufficient

- 现有 analytics 测试只断言计数与 attention，不覆盖跨权限组合、活动级 vs formal 标注、空集合。
- 现有 web 测试不覆盖图表原语、下钻、URL 状态、请求竞态、空态/错误态的可访问性。
- 现有 E2E 不覆盖公开主页、赛果、大屏、Ops 洞察的展示路径。
- 现有无障碍扫描未覆盖新增图表、焦点管理与 reduced-motion。

### 11.7 Anti-bloat decision

- 展示原语做一次，页面只组合；禁止每页复制一份图表实现。
- 默认不新建 analytics 服务或端点；优先组合现有权限端点。
- 不把 `tasks`/`schedule`/`attendance`/`incidents` 并入 analytics；需要时按各自权限单独读取。
- 不为图表引入完整图表库；手写 SVG 原语保持小而可控。
- 例外只读聚合必须证明现有响应无法满足，并单独评审。

### 11.8 Focused gates

```powershell
pnpm -C plus --filter @artflow-plus/web test
pnpm -C plus --filter @artflow-plus/web check
pnpm -C plus run check
pnpm -C plus run graph:check
uv run pytest tests/gates -q
uv run python tests/golden/validate_fixtures.py
pwsh -NoProfile -File scripts/check_docs.ps1
```

只有 6.2 例外通过时追加：

```powershell
pnpm -C plus --filter @artflow-plus/runtime test
pnpm -C plus --filter @artflow-plus/api test
pnpm -C plus run schema:check
```

数据库相关测试使用 `REQUIRE_DB=1`；浏览器 E2E 使用 `artflow_e2e` schema 与 `workers: 1`。

## 12. 里程碑与验收

| 里程碑 | 内容 | 出口 |
| --- | --- | --- |
| M1 展示基础层 | tokens、display 组件、图表/媒体/动效原语 | 组件单测、类型检查、包体积检查；零后端改动 |
| M2 公开面 | 活动主页、赛果、节目单、大屏、手卡、电子票、文章、嵌入 | 每条页面有加载/空/错误态；axe 扫描；E2E 公开旅程 |
| M3 Ops / Studio | Ops 总览与活动页、Studio 组合/诊断图；组合现有权限端点 | 权限/403、空态、下钻、URL 状态测试 |
| M4 Live / 打磨 | Live 节奏/评分/事故可视化、截图对比、性能与动效收口 | E2E、视觉截图、减少动效、打印/大屏验证、全量门禁 |

每个里程碑独立提交、独立验收、独立合并；不把四个里程碑塞进一个 PR。

> 实施状态：M1 展示基础层已完成（2026-12-03）；组件入口
> `plus/apps/web/src/components/display/index.ts`。

若 M3 发现现有响应确实无法满足某个图表，先单独提交一份只读聚合例外设计（含权限、契约、graph、测试），通过后再实施；不把例外混进展示 PR。

## 13. 风险与取舍

- **权限越界**：把 `tasks`/`schedule`/`attendance`/`incidents` 并入 analytics 会让只有 analytics 权限的角色看到其他域数据。本设计明确禁止，Ops 按端点组合。
- **mode 误读**：analytics 是活动级计数，可能混合多个 mode；UI 必须标注“全部模式”，formal 视图走带 mode 的端点。
- **客户端权威**：前端不得重排正式赛果、破平、晋级或计算选票；只展示服务端确认快照。
- **视觉一致性**：先建原语再改页面，避免每页一套图表语言；代价是 M1 看不到大面积页面变化。
- **性能**：图表 SVG 与多端点组合可能增加首屏成本；先测量，再决定懒加载、截断或索引。
- **可访问性**：图表天然对屏幕阅读器不友好；所有图表必须提供文本摘要与列表回退。
- **依赖**：`d3-scale`/`d3-shape` 体积小，但仍需锁定版本与包体积预算。
- **公开面隐私**：统计条只使用公开响应中已有的数据，不新增内部计数。

## 14. 替代方案

- **每页各自定制**：起效快，但图表/动效/空态分裂，长期维护成本高，不选。
- **数据先行**：先做全部聚合再做 UI，容易做出未使用的数据，且长时间看不到界面效果，不选。
- **把 `tasks`/`schedule`/`attendance`/`incidents` 并入 analytics**：会绕过各自读权限，违反权限边界，不选。
- **引入完整图表库**：开发快，但包体积、版本维护与设计一致性成本高；当前展示需求用 SVG 原语即可覆盖，不选。
- **新增公开聚合端点**：会复制公开 selector 并增加消费者边；优先复用现有公开响应，不选。
- **前端按分数重排/破平/晋级**：会把展示变成第二套权威，违反 GOAL，不选。

## 15. 自审记录（2026-12-03，两遍）

### 15.1 第一遍：前端常见问题

| 编号 | 发现 | 处理 |
| --- | --- | --- |
| F1 | 请求竞态、重复轮询、组件卸载后 setState | 10.1：AbortSignal、query key、cleanup、隐藏暂停 |
| F2 | URL 状态无校验、历史被按键刷屏 | 9：默认值/校验，输入用 replace，导航用 push |
| F3 | 秒级时钟导致整页重渲染 | 10.2：时钟/倒计时隔离，图表数据 memo |
| F4 | 图表对屏幕阅读器不可读 | 5.4 / 10.3：文本摘要、列表回退、aria-current、live region |
| F5 | 截断坐标轴、纯颜色编码误导数据 | 5.1 / 10.3：零基线、标签/纹理/数值、contrast/forced-colors |
| F6 | 大图/字体造成 CLS 与首屏压力 | 5.3 / 10.2：固定比例、懒加载、尺寸提示、code-split |
| F7 | 倒计时依赖客户端时钟 | 7 / 10.4：明确展示性质，不门控操作，时区/偏差处理 |
| F8 | 面板失败拖垮整页 | 10.7：面板级错误边界、独立重试 |
| F9 | 实时重连/重复订阅 | 8.4 / 10.1：沿用现有实时核心，cleanup 与退避 |
| F10 | 命令后读面不失效 | 6.5：命令成功后失效 analytics/readiness |
| F11 | XSS、token 进 URL、PII | 10.5：纯文本正文、hash 清理、参数校验、无 PII |
| F12 | 包体积与浏览器兼容 | 10.2 / 10.6：tree-shake、预算、observer/WAAPI 退化 |

### 15.2 第二遍：后端权威边界

| 编号 | 发现 | 处理 |
| --- | --- | --- |
| B1 | 把 `tasks`/`schedule`/`attendance`/`incidents` 并入 analytics 会绕过各自读权限 | 6.1 / 6.2 / 8.1：改为按端点组合，明确禁止并入 |
| B2 | analytics 现有计数是活动级，可能混合 mode | 6.4 / 11.3：标注“全部模式”，formal 走带 mode 端点 |
| B3 | 前端可能按分数重排或破平 | 7 / 13：只显示服务端确认快照，禁止客户端权威计算 |
| B4 | 公开面可能暴露未确认结果或票数 | 6.3 / 7：只读 active+confirmed+非 stale；不显示票数 |
| B5 | 新增公开聚合会复制 selector | 6.2：默认不新增；优先复用现有公开响应 |
| B6 | 新增读模型可能写入或改动权威路径 | 6.2 / 11.1：只读、无表/列、无命令/事件/outbox/audit |
| B7 | 权限 envelope 变化 | 6.2：不得扩大 analytics 权限域 |
| B8 | 迁移/索引可能引入 schema 漂移 | 6.2：仅索引迁移，重新生成 snapshot/types，`schema:check` |
| B9 | 展示失败影响现场操作 | 8 / 10.7：面板隔离，操作按钮与命令路径不变 |
| B10 | 只读聚合可能被当成权威 | 6.4 / 11.3：投影可 stale，HTTP 恢复优先 |

结论：修订后的默认路径是**前端展示 + 现有权限读面组合，零后端权威改动**；任何只读聚合例外都必须单独过权限、契约、Consumer Graph 与真实数据库测试。
