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
5. 让新增展示数据来自只读聚合，不复制权威 selector，不引入第二套业务系统。

本设计承接 2026-12-03 已完成的密码找回路由修复；该修复独立提交，不属于本设计范围。

## 2. 非目标

- 视频转码、缩略图服务、海报自动生成；
- 富文本/Markdown 编辑器与文章正文图片上传；
- 新的实时协议、跨实例 WebSocket 广播；
- 地图、3D 场景、复杂动画编排；
- 引入完整图表库（Recharts/visx）或状态管理库；
- 改写任何命令、事实、投影或发布路径；
- 为展示新增数据库表。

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
  现有 API + 只读聚合（扩展 analytics）
```

约束：

- `components/display/*` 不导入 `api/*`、不读路由参数、不做权限判断；只接收已准备好的数据。
- 页面通过 TanStack Query 获取数据，再把数据传给展示原语；不在展示原语里发请求。
- 图表全部 SVG；只新增 `d3-scale`、`d3-shape` 及其类型作为轻量工具。
- 动效用 CSS transition / Web Animations API；不引入动效库。
- 继续沿用 `paper` / `graphite` / `afterglow` 三套主题，不新建视觉体系。
- 不新增全局状态库；标签、筛选、下钻等 URL 状态使用 TanStack Router search params。

## 5. 展示基础层

### 5.1 Token

在 `styles/palette.css` 增加每套主题可覆盖的图表色板：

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

## 6. 只读数据面

### 6.1 扩展现有运营分析

不新增路由模块，扩展现有 `GET /api/activities/:id/operations/analytics` 的响应（`ActivityAnalyticsResponseSchema`）。新增字段全部为只读聚合，保持向后兼容：

```text
tasks:      { total, byStatus }
schedule:   { totalEntries, bySlotKey, byMode }
attendance: { total, byStatus }
incidents:  { total, byStatus }
materialChecks.byPurpose: { [purpose]: { total, byStatus } }
```

说明：

- `tasks` 来自版本化任务行；`schedule` 来自当前 mode 的 schedule entry；`attendance` 来自签到事实；`incidents` 来自 incident 行。
- `schedule.byMode` 必须显式区分 `test/rehearsal/formal`；正式展示默认只读 `formal`，UI 可切换查看其他 mode，但不混算。
- `materialChecks.byPurpose` 依赖 materials 的 purpose；没有 purpose 的历史行归入 `unknown`。
- 现有字段保持不变；新字段在旧数据为空时返回零值，不返回 `null`（除非现有语义已用 null）。
- 只读聚合不经过命令、不写 receipt/audit/outbox。

### 6.2 公开面不新增 selector

公开页的统计条与时间轴直接消费现有：

- `GET /api/public/events/:publicCode`（活动、资料、节目单、赛果、参与者）
- `GET /api/public/activities/:publicCode/current`
- `GET /api/public/results/:publicCode`
- `GET /api/public/programs/:publicCode`

不在公开面新增聚合端点，避免复制公开 selector 与新增消费者边。若 M2 出现现有响应确实无法表达的指标，再单独提出只读端点并更新 Consumer Graph。

### 6.3 权限与缓存

- 扩展的 analytics 继续使用 `config.access = "analytics"` 与现有权限集合。
- 公开读继续匿名、限流、`cache-control: no-store`；展示层不改变缓存语义。
- 聚合查询必须可在现有索引上完成；若测量发现慢查询，先加索引迁移并重新生成 `schema.snapshot.json` 与 `types.ts`，不把 `SELECT *` 带进页面。

### 6.4 模式隔离

- 新增字段必须按 mode 分区读取；`test`/`rehearsal` 的事实不得进入 `formal` 展示。
- Ops 页面可显式切换 mode；切换状态写入 URL，不写数据库。
- 聚合读模型不是权威；页面必须能从 HTTP 恢复，不依赖实时推送。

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

所有公开页：

- 保留现有轮询节奏；不新增 WebSocket 依赖。
- 空态、错误态、加载态使用统一展示原语。
- 不暴露内部 id、联系方式、报名答案或材料字节。

## 8. Ops / Studio / Live

### 8.1 Ops 总览 `/ops`

- 风险热力图：按活动/严重度聚合现有风险板。
- readiness 环：任务、材料、名单、排期四类完成度。
- 报名漏斗：`registration.byStatus`。
- 材料完成度：`materialChecks.byStatus` + `byPurpose`。
- 排期负载：`schedule.bySlotKey` / `byMode`。
- 现场节奏与事故脉冲：competition/incident 聚合。
- 待处理清单：可下钻到活动页对应卡片。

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
- 保留现有实时订阅与 5 秒轮询兜底；图表不是权威。

## 9. 交互深度

- 标签、筛选、mode、下钻目标写入 URL search params；刷新可恢复。
- 键盘：Tab 顺序、Escape 关闭浮层、方向键在时间轴/排名列表中移动。
- 表格：吸顶表头、结果计数、清除筛选、分页保持现有服务端/客户端策略。
- 图表：点击数据点可下钻到对应列表；无数据时给出下一步操作。
- 不引入乐观写入；所有操作仍走现有命令与错误映射。

## 10. 错误、空态、性能

- 统一 `EmptyState` / `ErrorState` / `PendingState` 的展示原语，页面只提供文案与下一步。
- 图表数据缺失时显示“暂无数据”与原因，不显示误导性的零值图。
- 大屏/主页倒计时在页面隐藏时暂停；`document.visibilityState` 恢复后重新同步。
- 图表 SVG 限制节点数量；排名/列表超过阈值时只渲染可视区或前 N 项并提供“查看全部”。
- 不新增图片转码；封面与原图通过 `loading="lazy"`、`decoding="async"`、固定比例控制布局抖动。
- 新增依赖只有 `d3-scale`、`d3-shape`；构建后检查包体积，超过预算则改用手写比例尺。

## 11. Test architecture

### 11.1 Contracts / capabilities touched

- 扩展 `packages/contracts/src/analytics.ts` 的 `ActivityAnalyticsResponseSchema`；不新增 capability，不改 capability compiler。
- 不改命令、事件、outbox、receipt、audit 或发布路径。
- 新字段保持向后兼容；旧客户端忽略未知字段。

### 11.2 Consumers / read models affected

- Consumer Graph：`ActivityAnalyticsCard`、Workspace、Ops 总览、Ops 活动页、Studio readiness。
- 读模型：`analytics-service` 的 activity analytics 聚合。
- 路由：`GET /api/activities/:id/operations/analytics`（`activity.ts`）权限不变。
- 公开面继续消费既有公开读端点，不新增公开消费者。

### 11.3 Lifecycle edges / terminal guards / mode isolation

- 本设计只读，不新增生命周期边或终态写保护。
- `test` / `rehearsal` / `formal` 聚合必须分区；正式展示默认 `formal`，切换 mode 只影响读取。
- 活动 `draft/closed/archived` 的读取边界沿用现有 analytics 权限与 404 语义。
- 投影 stale 时页面显示 stale 提示，仍以 HTTP 当前读为准。

### 11.4 Adapters

- 不新增契约 harness adapter；本设计没有 capability 生命周期。
- 聚合读模型使用真实 PostgreSQL 的运行时测试，不 mock repository。
- 展示原语使用组件单测；页面使用现有路由测试工具。

### 11.5 Fault and recovery cases

- 聚合接口 500/超时：页面保留活动标题与导航，数据区显示错误态与重试。
- 空数据：新活动、无节目、无赛果、无任务、无排期、无签到、无事故。
- 权限不足：analytics 403 时只显示无权限说明，不泄露计数。
- 部分数据缺失：`byPurpose` 缺 purpose、schedule 无 entry、tasks 未同步。
- 大屏/主页断网：保留最后成功数据并显示 stale/重连提示，恢复后 HTTP 刷新。
- 减少动效：所有动画在 `prefers-reduced-motion` 下可立即到达终态。

### 11.6 Why existing tests are insufficient

- 现有 analytics 测试只断言计数与 attention，不覆盖新增分组、mode 分区、空集合。
- 现有 web 测试不覆盖图表原语、下钻、URL 状态、空态/错误态的可访问性。
- 现有 E2E 不覆盖公开主页、赛果、大屏、Ops 洞察的展示路径。
- 现有无障碍扫描未覆盖新增图表与下钻交互。

### 11.7 Anti-bloat decision

- 扩展 `ActivityAnalyticsResponseSchema` 与 `analytics-service`，不新建 per-page analytics 服务。
- 图表/媒体/动效做一次展示原语，页面只组合；禁止每页复制一份图表实现。
- 不为每个指标新增端点；先扩展现有聚合，只有公开 selector 无法表达时才新增公开端点。
- 不为图表引入完整图表库；手写 SVG 原语保持小而可控。

### 11.8 Focused gates

```powershell
pnpm -C plus --filter @artflow-plus/contracts check
pnpm -C plus --filter @artflow-plus/runtime test
pnpm -C plus --filter @artflow-plus/api test
pnpm -C plus --filter @artflow-plus/web test
pnpm -C plus run check
pnpm -C plus run graph:check
uv run pytest tests/gates -q
uv run python tests/golden/validate_fixtures.py
pwsh -NoProfile -File scripts/check_docs.ps1
```

数据库相关测试使用 `REQUIRE_DB=1`；浏览器 E2E 使用 `artflow_e2e` schema 与 `workers: 1`。

## 12. 里程碑与验收

| 里程碑 | 内容 | 出口 |
| --- | --- | --- |
| M1 展示基础层 | tokens、display 组件、图表/媒体/动效原语、analytics 契约扩展 | 组件单测、runtime/api 聚合测试、类型检查、包体积检查 |
| M2 公开面 | 活动主页、赛果、节目单、大屏、手卡、电子票、文章、嵌入 | 每条页面有加载/空/错误态；axe 扫描；E2E 公开旅程 |
| M3 Ops / Studio | Ops 总览与活动页、Studio 组合/诊断图 | 数据下钻、URL 状态、权限与空态测试 |
| M4 Live / 打磨 | Live 节奏/评分/事故可视化、截图对比、性能与动效收口 | E2E、视觉截图、减少动效验证、全量门禁 |

每个里程碑独立提交、独立验收、独立合并；不把四个里程碑塞进一个 PR。

## 13. 风险与取舍

- **视觉一致性**：先建原语再改页面，避免每页一套图表语言；代价是 M1 看不到大面积页面变化。
- **数据正确性**：新增聚合必须按 mode 分区，且不复制权威 selector；代价是 analytics 服务需要更多真实数据库测试。
- **性能**：图表 SVG 与聚合查询可能增加首屏成本；先测量，再决定索引或前端截断。
- **可访问性**：图表天然对屏幕阅读器不友好；所有图表必须提供文本摘要与列表回退。
- **依赖**：`d3-scale`/`d3-shape` 体积小，但仍需锁定版本与包体积预算。
- **公开面隐私**：统计条只使用公开响应中已有的数据，不新增内部计数。

## 14. 替代方案

- **每页各自定制**：起效快，但图表/动效/空态分裂，长期维护成本高，不选。
- **数据先行**：先做全部聚合再做 UI，容易做出未使用的数据，且长时间看不到界面效果，不选。
- **引入完整图表库**：开发快，但包体积、版本维护与设计一致性成本高；当前展示需求用 SVG 原语即可覆盖，不选。
- **新增公开聚合端点**：会复制公开 selector 并增加消费者边；优先复用现有公开响应，不选。
