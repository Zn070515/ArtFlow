# Console 展示丰富化（M3）实施计划

- **Status**: in progress
- **Date**: 2026-12-03
- **Spec**: [2026-12-03-frontend-display-richness-design.md](../specs/2026-12-03-frontend-display-richness-design.md)
- **Depends on**: M1 `components/display/index.ts`、M2 公开面（已合并）

## 1. 目标

在不新增后端接口、不改变权限与命令路径的前提下，用 M1 原语丰富 Ops 与 Studio：

- Ops 总览：风险分布可视化、就绪比例。
- Ops 活动页：运营分析卡增加报名/材料/回合图表。
- Studio：上线就绪环、能力组合摘要。
- 所有图表只消费现有 `analytics` / `risks` / `studio-state` 数据；不复制 selector。

## 2. 非目标

- 不新增 API、contracts、migration、capability；
- 不把 tasks/schedule/attendance/incidents 并入 analytics；
- 不改变任何命令按钮的权限、确认流程或写路径；
- 不引入新依赖；
- 不做实时推送或下钻到新接口。

## 3. 文件范围

- `plus/apps/web/src/routes/ops.tsx`
- `plus/apps/web/src/routes/ops.test.tsx`
- `plus/apps/web/src/components/ops/ActivityAnalyticsCard.tsx`
- `plus/apps/web/src/components/ops/ActivityAnalyticsCard.test.tsx`
- `plus/apps/web/src/components/studio/StudioReadiness.tsx`
- `plus/apps/web/src/routes/studioActivity.tsx`
- `plus/apps/web/src/styles/ops.css`
- `plus/apps/web/src/styles/studio-wizard.css`

不改 `components/display/*`（除必要修复）、`app.ts`、`packages/*`、API、数据库。

## 4. 任务

### 4.1 Ops 总览

- 在风险总览卡内加入 `StackedBar`（风险分布）与 `DonutGauge`（就绪活动比例）。
- 使用现有 `summary` 计数与 `riskRows.length`；无风险数据时显示空态/0%。
- 保留现有文字统计、筛选、表格与“风险未知”降级。
- 测试：风险分布图存在；就绪环 aria-label 正确；无分析权限时不渲染图表。

### 4.2 Ops 活动页

- `ActivityAnalyticsCard` 增加：
  - 报名状态 `BarSeries`；
  - 材料状态 `StackedBar` + `DataLegend`；
  - 回合就绪 `DonutGauge`。
- 数据全部来自现有 `ActivityAnalyticsResponse`；空集合用 `ChartFrame` 空态。
- 保留现有六项文字统计与 attention 列表。
- 测试：报名/材料图存在；回合 1/2 显示 50%；空数据不渲染误导性零值图。

### 4.3 Studio

- `StudioReadiness` 头部增加 `DonutGauge`（completed/total）并保留现有步骤列表与 Badge。
- `GuidedSummary` 增加 `StatStrip`：启用能力、已编译能力、已发布版本、运行中会话。
- 不改变发布/激活/会话按钮行为。
- 测试：现有 `deriveReadiness` 测试继续通过；页面渲染不回归。

## 5. Test architecture

- **Contracts / 契约**：不新增或修改 contract；图表只消费现有 TypeScript 响应类型。
- **Consumers / 消费者**：Ops 总览、Ops 活动页、Studio 活动页；不新增数据消费者或读模型。
- **Lifecycle / 生命周期**：纯展示；无生命周期边、终态写保护或 mode 写入。
- **Adapters / 适配器**：不新增 contract adapter；使用现有页面测试 mock 与 M1 组件测试。
- **Fault / 故障**：风险接口 403/失败、analytics 为空、回合为 0、材料为空、Studio 状态只读；图表隐藏或显示空态，不泄露计数。
- **Why existing tests are insufficient / 现有测试为何不足**：现有 analytics 测试只断言计数与 attention，不覆盖材料状态标签、能力未启用时的图表隐藏、回合就绪环；现有 Ops/Studio 测试不渲染新图表。新增卡片测试补齐这些展示契约，避免把“零值图”或“— 状态”当成正常展示。
- **Anti-bloat / 反膨胀**：复用 M1 原语；只增强现有卡片，不新建 per-page 图表组件；不新增数据域。
- **Gates / 门禁**：`pnpm -C plus --filter @artflow-plus/web test`、`web check`、`pnpm -C plus run check`、`uv run pytest tests/gates -q`、`check_docs.ps1`；不跑 `schema:check`，因为无 schema 变更。

## 6. 验收

- Ops/Studio 新图表有可访问名称与空态。
- 现有风险筛选、报名/名单操作、Studio 发布流程不变。
- 无后端文件改动。
- 全量 web 测试、workspace check、结构门禁、文档校验通过。
