# 公开面展示丰富化（M2）实施计划

- **Status**: in progress
- **Date**: 2026-12-03
- **Spec**: [2026-12-03-frontend-display-richness-design.md](../specs/2026-12-03-frontend-display-richness-design.md)
- **Depends on**: M1 `components/display/index.ts`（已完成）

## 1. 目标

用 M1 的展示原语丰富公开面与现场展示，不新增后端接口、不改权威写路径：

- 活动主页、赛果、节目单、大屏、主持手卡、打印包、电子票、文章、嵌入页。
- 所有页面只消费现有公开响应；不新增 selector，不在客户端重算正式结果。
- 保留现有轮询、分享、二维码、打印、反馈等行为。

## 2. 非目标

- 不新增 API、contracts、migration、capability；
- 不修改 `components/display/*`、`styles/display.css`、`themes.css`、`global.css`、`main.tsx`；
- 不引入新依赖；
- 不改变公开页的权限、限流、缓存或数据可见性；
- 不做视频转码、缩略图、富文本。

## 3. 文件所有权（并行开发）

| 代理 | 页面文件 | 测试文件 | 可改 CSS |
| --- | --- | --- | --- |
| A Portal | `routes/publicEvent.tsx`、`routes/results.tsx` | 对应 `*.test.tsx`（没有则新建） | `styles/portal-event.css` |
| B On-site | `routes/screen.tsx`、`routes/hostCard.tsx`、`routes/print.tsx` | 对应 `*.test.tsx` | `styles/screen.css`；新建 `styles/on-site.css` 并在路由内导入 |
| C Program/Ticket | `routes/program.tsx`、`routes/ticket.tsx` | 对应 `*.test.tsx` | `styles/ticket.css`；新建 `styles/program-ticket.css` 并在路由内导入 |
| D Article/Embed | `routes/articles.tsx`、`routes/article.tsx`、`routes/embed.tsx` | 对应 `*.test.tsx` | `styles/articles.css`、`styles/portal-embed.css` |

硬规则：

- 只改上表列出的文件；需要改共享文件时停止并报告，不要自行跨域修改。
- 不执行 `git commit`、不切换分支、不删除文件。
- 新 CSS 必须放在自己的 CSS 文件里，并从所属路由模块导入；不要改 `main.tsx`/`global.css`。
- 只使用已定义的 CSS 变量；运行 `token-contract` 测试。
- 所有展示原语从 `../components/display/index.js` 导入。
- 赛果/排名只按服务端顺序展示；禁止前端排序、破平、晋级或获奖计算。
- 节目单/当前节目只读正式发布；不推断草稿。
- 参与者人数遵守 `participantsVisible`；不展示内部 id、联系方式、答案。
- 倒计时只是展示，不门控任何操作。

## 4. 页面任务

### A. 活动主页 + 赛果

活动主页 `publicEvent.tsx`：

- `EditorialHero`：标题、组织者/场地、封面；保留状态与分享/二维码。
- `StatStrip`：节目数、已发布赛果数、参与者数（仅公开可见时）。
- `SectionHeader` + `Timeline`：节目/Now-Next；当前项高亮。
- 赛果区块：最新赛果前三用 `Podium`；保留完整赛果链接。
- `Reveal` 包裹非关键区块；尊重 reduced motion。
- 保留 15s/60s 轮询、公告、FAQ、反馈、日历。

赛果页 `results.tsx`：

- `Podium` 展示前三；`RankBars` 展示完整排名；按服务端顺序。
- 多赛段用现有状态做切换，不新增接口；空赛果显示统一空态。
- `SectionHeader` + `Reveal`。

测试：

- 主页渲染 hero、统计条、节目时间轴、前三赛果。
- 赛果页渲染领奖台与排名条，且保持服务端顺序。
- 空数据/无赛果空态。

### B. 大屏 + 主持手卡 + 打印包

大屏 `screen.tsx`：

- `StatusPulse` 显示进行中/已结束；保留时钟与全屏。
- `SectionHeader`/`Timeline` 强化 Now/Next；`RankBars` 或列表展示最新赛果。
- 若有明确的下一项开始时间，使用 `CountdownRing`；没有则不伪造时间。
- 保留 10s/60s 轮询与二维码。

主持手卡 `hostCard.tsx`：

- `Timeline` 展示 cue sheet（当前项高亮、备注）；`StatusPulse` 显示状态。
- 保留打印按钮与完整赛果。

打印包 `print.tsx`：

- 保留 6 张二维码卡与 HTTPS 警告；用 `SectionHeader` 改善版面。
- 不新增数据。

测试：

- 大屏 Now/Next、最新赛果、状态。
- 手卡当前项与备注。
- 打印包 6 张卡与警告。

### C. 节目单 + 电子票

节目单 `program.tsx`：

- `Timeline` 展示节目与时间/备注，当前项高亮；保留主持大字与打印。
- `SectionHeader` 改善版面。

电子票 `ticket.tsx`：

- `StatusPulse` 显示票状态；`SectionHeader`/`StatStrip` 展示活动与场次信息。
- 保留凭证校验、二维码、Now/Next、投票入口、复制/打印。

测试：

- 节目单当前项、打印按钮。
- 电子票状态、二维码、Now/Next；无效凭证错误态。

### D. 文章 + 嵌入

文章列表 `articles.tsx`：

- `SectionHeader`、`PosterImage` 封面、`Reveal` 列表项。

文章详情 `article.tsx`：

- `EditorialHero` 封面与标题；正文保持纯文本；日期/作者。
- 不引入 Markdown/富文本。

嵌入 `embed.tsx`：

- `StatusPulse`、Now/Next 列表、最新赛果前三；保持紧凑、无导航、只读。
- 不新增请求或写入口。

测试：

- 文章列表封面 alt 与标题。
- 文章详情标题/正文/日期。
- 嵌入页 Now/Next 与赛果摘要。

## 4.1 实施记录（2026-12-03）

- **A 组**：活动主页新增公开统计条（节目/赛果/参与者），赛果页新增“正式赛果”状态与赛段/名次/奖项概览。保留现有 `EventHero`、`ResultsView` 的领域化领奖台与排名，不重复替换为通用组件。
- **B 组**：大屏新增状态脉冲与下一节目倒计时；主持手卡用时间轴展示流程并保留打印。
- **C 组**：节目单改用时间轴并新增“正式节目单”状态；电子票新增票状态脉冲。
- **D 组**：文章列表改用 `PosterImage`，文章详情改用 `EditorialHero`；嵌入卡片新增状态脉冲。
- **修复**：M1 通用 `Podium` 与现有赛果页 `.podium` 的 CSS 冲突，已命名空间化为 `.display-podium*`。
- **偏离计划**：活动主页保留原有 `EventHero` 而不是替换为 `EditorialHero`，以保留报名/赛果/时间相位逻辑；赛果页保留既有领域领奖台。这是为了避免把领域组件降级成通用展示原语。

## 5. Test architecture

- **Contracts / 契约**：不新增或修改 contract；页面只消费现有公开响应类型。
- **Consumers / 消费者**：公开主页、赛果、节目单、大屏、手卡、打印、电子票、文章、嵌入；不新增公开 selector。
- **Lifecycle / 生命周期**：纯展示改动，无生命周期边、终态或 mode 写入；正式数据只读已发布快照。
- **Adapters / 适配器**：不新增 contract adapter；页面测试使用现有 API mock 与 Testing Library。
- **Fault / 故障**：空数据、无赛果、无节目、无效凭证、403/404、断网 stale、reduced motion、打印/超宽屏。
- **Anti-bloat / 反膨胀**：复用 M1 原语；禁止每页复制图表；不新增依赖或数据域。
- **Gates / 门禁**：各页面 focused vitest、`pnpm -C plus --filter @artflow-plus/web check`、`pnpm -C plus run check`、`uv run pytest tests/gates -q`、`scripts/check_docs.ps1`。

## 6. 验收

- 每个页面有加载/空/错误态，且不破坏现有行为。
- 公开页无内部 id、无 PII、无实时票数。
- 赛果/排名按服务端顺序；无客户端权威计算。
- 无后端文件改动。
- 全量 web 测试、workspace check、结构门禁、文档校验通过。
