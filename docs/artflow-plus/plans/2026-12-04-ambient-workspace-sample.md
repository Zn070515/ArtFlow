# Ambient OS Workspace 样板

- **Status**: implemented
- **Date**: 2026-12-04
- **Related**: [frontend-display-richness-design.md](../specs/2026-12-03-frontend-display-richness-design.md)、
  [ADR-0057 Ambient OS 视觉方向](../../architecture/adr/0057-ambient-os-visual-direction.md)

## 1. 目标

把 Workspace 做成 Ambient OS 的第一块完整视觉样板，并把同一材质扩展到 Console 与 Portal：

- Workspace：Aurora 环境背景、鼠标跟随聚光、玻璃卡片、悬停倾斜与状态环境光。
- Studio：克制的玻璃编辑工作台、能力依赖与诊断反馈。
- Ops：玻璃仪表盘、风险热区与数据图形。
- Live：指挥中心材质、状态脉冲与呼吸边框。
- Portal：活动主页的环境光与入场编排、赛果舞台光、大屏光晕。
- 状态仍由文字与 Badge 表达，颜色/动效仅是辅助。

## 2. 非目标

- 不改任何业务查询、权限、命令或数据结构。
- 不引入 WebGL、Three.js 或新的动效/图表库。
- 不做全站主题重写；`graphite/afterglow` 保留，`paper` 浅色主题已按 ADR-0057 移除。
- 账号、报名、登录与评分页面也使用基础 Ambient 材质；表格保持近不透明以保留
  阅读密度。

## 3. 实现

### 3.1 背景层

- `components/shell/AmbientBackdrop.tsx`：三个模糊光斑、鼠标聚光、轻微颗粒。
- `ConsoleShell` 与 `JudgeShell` 在所有 Console 路由渲染 backdrop：命名 surface
  使用 `data-ambient="workspace|studio|ops|live|judge"`，其余（报名、登录、账号）
  使用 `data-ambient="console"` 的基础材质。
- 指针位置通过 `requestAnimationFrame` 写入 CSS 变量，不触发 React 重渲染。
- `prefers-reduced-motion` 下关闭光斑漂移与卡片过渡。

### 3.2 卡片

- `useAmbientCard` 在卡片上写入 `--pointer-x/y`、`--tilt-x/y`，`pointerEnter/Leave` 控制 `is-hovering`。
- `WorkspaceActivityCard` 外层包 `.ambient-card`，`data-tone` 由 `attentionCount` 与活动状态决定。
- 玻璃材质、内高光、径向聚光、聚焦轮廓全部由 `styles/ambient.css` 控制。

### 3.3 Token

- `ambient.css` 在 `[data-ambient="workspace"]` 下定义背景、玻璃、光斑与聚光变量；`paper` 主题有一组浅色覆盖。
- 所有动画变量复用 `--ease-standard` / `--ease-emphasized`。

### 3.4 Surface personalities

| 表面 | 材质 | 实现 |
| --- | --- | --- |
| Workspace | B + C | 最强 Aurora、鼠标聚光、卡片倾斜、聚合状态环境光 |
| Studio | C + 少量 D | 玻璃卡片、就绪环、能力依赖 chip、诊断光 |
| Ops | C + D | 玻璃卡片、风险热区辉光、数据图形 |
| Live | D + B | 指挥条呼吸边框、冷青环境光、状态脉冲 |
| Portal | B + C | 活动主页环境光与入场、赛果舞台光、大屏光晕 |

## 4. 测试

- `AmbientBackdrop.test.tsx`：装饰层存在且 `aria-hidden`。
- `shell.test.tsx`：Workspace / Studio / Ops / Live 分别渲染 backdrop；账号与
  报名页面不渲染。
- `workspace.test.tsx`：attention 卡片带 `data-tone="attention"`；`pointerEnter/Leave` 切换 `is-hovering`。
- `theme.test.ts`：默认 Console 仍不透明；Ambient 玻璃只在 `data-ambient="workspace"` 作用域出现。
- `token-contract`：新增 CSS 变量全部有定义。

## 5. Test architecture

- **Contracts / 契约**：不新增或修改 contract；纯展示层。
- **Consumers / 消费者**：Workspace 卡片与 ConsoleShell；不新增数据查询。
- **Lifecycle / 生命周期**：无生命周期、终态或 mode 写入。
- **Adapters / 适配器**：不新增 contract adapter；使用现有 shell/workspace 组件测试。
- **Fault / 故障**：减少动效、触摸设备、无 hover、主题切换；均退化为静态材质，不隐藏信息。
- **Anti-bloat / 反膨胀**：一个背景组件 + 一个指针 hook + 一个 CSS 文件；不复制到其他页面。
- **Why existing tests are insufficient / 现有测试为何不足**：现有测试只断言文字与导航，不覆盖背景作用域、卡片状态 tone、hover 状态、全 Console surface 的材质一致性，以及浅色主题移除后的回退。
- **Gates / 门禁**：`pnpm -C plus --filter @artflow-plus/web test`、`web check`、`pnpm -C plus run check`、`uv run pytest tests/gates -q`、`check_docs.ps1`、`test:e2e`。

## 6. 验收

- Workspace、Studio、Ops、Live 在 graphite/paper 下均可见环境光与玻璃卡片。
- Workspace 悬停卡片有聚光、轻微倾斜和抬升；减少动效时无位移。
- Portal 的活动主页、赛果与大屏有环境光与入场编排。
- 账号与报名表单使用同一深色玻璃卡片；表格保持近不透明表面。
- 全量测试、类型检查、结构门禁、文档校验通过。

## 7. 收尾（2026-12-04）

D 柱（Futuristic Console）的剩余空白已补齐：

- `DonutGauge` 改为可过渡的 stroke ring，数值变化有 520ms 过渡与轻微辉光；
- `CountUp` 首次渲染直接显示真实值，只在更新时计数；接入 Ops 聚合数字、
  风险计数与 Live 统计，避免指标闪 0；
- Live 指挥条增加沿 `offset-path: inset(...)` 移动的光点边框与 opacity 呼吸光晕
  （合成为主，减少动效时关闭）；
- Ops 的 blocked/attention 聚合增加呼吸圆点与关键数字辉光，普通表格行不闪烁；
- 删除未使用的 `.live-pace-card` 样式；
- 新增 `ambient-budget.test.ts`（模糊层与 `will-change` 预算）与 graphite 对比度
  断言；a11y E2E 增加 graphite 的 Workspace / Ops / Live 审计；
- 方向固化到 [ADR-0057](../../architecture/adr/0057-ambient-os-visual-direction.md)，
  旧的双壳文档保留历史并指向新 ADR。
