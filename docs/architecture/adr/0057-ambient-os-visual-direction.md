# ADR-0057: Ambient OS 视觉方向（B/C/D）

- **Status**: accepted
- **Date**: 2026-12-04
- **Supersedes**: `docs/artflow-plus/frontend-design-direction.md` §7 中“Console 不使用 backdrop-filter、默认无阴影、玻璃只在 Portal”的条款；仅限 `data-ambient` 作用域，其余 Console 规则继续有效。

## 背景

2026-10-27 的双壳方向把 Console 定成“密度优先、无玻璃、无大阴影”的工具页。
2026-12-04 起，Workspace 样板把同一材质扩展到 Studio / Ops / Live / Portal，
方向变成三层：

- **B · Aurora Glass**：深色渐变背景、流动环境光、鼠标聚光、悬浮面板；
- **C · Soft Glass**：低饱和磨砂玻璃、柔和光影、半透明卡片；
- **D · Futuristic Console**：发光数据、动态仪表、状态脉冲、流动边框、精密控制台布局。

代码已经落地，但旧文档仍写着“Console 禁止玻璃与阴影”，后续 review 会按旧规则打回。
本 ADR 把新方向固定下来，并给出边界、例外和验证方式。

## 决策

1. **采用 Ambient OS 作为全平台 Console 的正式视觉方向。**
   - `workspace`：B + C，最强环境光、聚光、卡片倾斜与状态环境光。
   - `studio`：C + 少量 D，克制的玻璃编辑器与就绪反馈。
   - `ops`：C + D，玻璃仪表盘、风险脉冲、关键数字辉光。
   - `live`：D + B，指挥条呼吸阴影与流动边框、冷青环境光、状态脉冲。
   - `join`、`login`、`accounts`、`judge`：基础 Ambient 材质；卡片同样使用深色
     玻璃与细边，表格保持近不透明以便阅读。
   - Portal 的活动主页、赛果、大屏：B + C，环境光与入场编排（Afterglow 不变）。
2. **移除 paper 浅色主题**：`ThemeName` 只保留 `graphite` 与 `afterglow`；默认
   主题为 `graphite`，旧的 `localStorage["artflow-theme"]="paper"` 回退到
   `graphite`。不再提供浅色/深色切换入口。
3. **D 的“动”必须有静态退路**：所有动画在 `prefers-reduced-motion: reduce`
   下关闭；状态仍由文字与 Badge 表达，颜色和动效只是辅助。
4. **性能有预算**：`ambient.css` 的 `backdrop-filter` 数量、`will-change` 数量由
   `ambient-budget.test.ts` 约束；新增模糊层必须先说明理由。
5. **对比度单独验证**：ambient graphite 的文字/背景对比度进入
   `theme-contrast.test.ts`；a11y E2E 覆盖 Console（graphite）与公开页
   （afterglow）。不透明白底只保留在二维码、打印与屏幕 QR 等必须白底的场景。

## D 的具体实现口径

- 仪表：`DonutGauge` 使用可过渡的 stroke ring，数值变化 520ms 过渡并带轻微
  drop-shadow；`CountdownRing` 保持每秒更新。
- 数据：`CountUp` 首次渲染直接显示真实值，只在后续更新时计数，避免 Live 指标
  闪 0；用于 Ops 聚合数字、Live 统计与风险计数。
- 流动边框：Live 指挥条用固定尺寸光点沿 `offset-path: inset(...)` 移动（transform
  型动画，不逐帧重绘渐变）；不支持该 motion path 的浏览器退化为静态染色边。
- 呼吸光晕：Live 指挥条的阴影放在伪元素上，只动画 `opacity`，不逐帧重绘 `box-shadow`。
- 状态脉冲：Live 事故、Workspace 状态条、Ops 的 blocked/attention 聚合使用
  呼吸圆点；普通表格行不闪烁。
- 辉光：只给关键数字与容器加低强度 `text-shadow` / `box-shadow`，不改变文字色值。

## 替代方案

- **维持“Console 无玻璃、无阴影”**：与已落地的 B/C 方向冲突，界面已经使用玻璃
  卡片与聚光；不选。
- **全站 WebGL 背景**：成本、功耗与可访问性都更高，且 Console 已有 CSS 背景；
  不选。
- **玻璃应用到报名/账号表单**：叠在动态背景上的密集表单对比度与可读性更差；
  不选。
- **所有卡片都加流动边框**：会变成持续噪声，且叠加更多合成层；只在 Live 指挥条
  使用，不选全站方案。

## 后果

- `frontend-design-direction.md` 的 §7 对 `data-ambient` 页面不再适用，其余
  Console 规则仍有效；文档需保留历史并指向本 ADR。
- 浅色主题被删除：任何依赖 `paper` 的假设（测试、token 页、截图基线）都必须
  同步更新；旧用户偏好自动回退到 `graphite`。
- 合成层数量上升，低端设备需要抽样验证；预算测试防止继续膨胀。
- 新增动画必须同时提供 reduced-motion 退路和对比度验证。
- Portal 的鼠标聚光仍然只属于 Console；Portal 继续使用既有 Aurora/静态背景。

## 验证

- `pnpm -C plus --filter @artflow-plus/web test`：包含 display、contrast、budget 测试。
- `pnpm -C plus --filter @artflow-plus/web check`。
- `pnpm -C plus --filter @artflow-plus/web test:e2e -- a11y.spec.ts`：Console
  以 graphite 审计，公开页以 afterglow 审计。
- `pnpm -C plus --filter @artflow-plus/web test:e2e -- tokens.spec.ts`：浅色主题
  移除后的 token 基线更新。
- 人工性能抽样：1440×900、无 CPU 节流与 6× 节流各 10 秒，记录 Workspace、
  Ops、Live 的帧率与长任务；目标 idle ≥ 50fps。抽样结果写入 PR 描述，不进入
  CI 硬门禁（宿主性能不可复现）。
  - 2026-12-04 本机抽样（Windows 11 / Playwright Chromium / 1440×900 / 5s）：
    Workspace 12 张卡片、15 个合成模糊元素（移除卡片内公开码 chip 的 blur 后
    由 27 降至 15），60.1 fps；Live 指挥页 6 个模糊元素，59.9 fps。未做 CPU
    节流，低端设备仍需按上述协议复测。
