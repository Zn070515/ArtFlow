# Live 展示丰富化与收口（M4）实施计划

- **Status**: in progress
- **Date**: 2026-12-03
- **Spec**: [2026-12-03-frontend-display-richness-design.md](../specs/2026-12-03-frontend-display-richness-design.md)
- **Depends on**: M1 展示原语、M2 公开面、M3 Console（均已合并）

## 1. 目标

用 M1 原语丰富 Live 现场指挥面，并完成展示程序的收口：

- 现场指挥条增加当前轮次、评分进度、评委席位、HOLD 轮次指标。
- 评分进度用 `DonutGauge` 可视化；没有当前表演时展示席位就绪。
- 现场事故摘要用 `StatusPulse` 强化未解决状态。
- 保持实时订阅、5 秒轮询兜底、命令权限与所有操作流程不变。

## 2. 非目标

- 不新增 API、contracts、migration、capability；
- 不改变命令、事件、outbox、投影或权限；
- 不新增实时 topic 或跨实例广播；
- 不引入新依赖；
- 不做视频/音频处理或 3D 场景。

## 3. 文件范围

- `plus/apps/web/src/components/live/LiveCommandBar.tsx`
- `plus/apps/web/src/components/live/LiveCommandBar.test.tsx`
- `plus/apps/web/src/components/live/IncidentSummary.tsx`
- `plus/apps/web/src/styles/live-command.css`

不改 `components/display/*`、`app.ts`、`packages/*`、API、数据库。

## 4. 任务

### 4.1 现场指挥条指标

- 在指挥条头部下方增加 `StatStrip`：
  - 当前轮次：`焦点轮次/总轮次`，无焦点时 `—`；
  - 评分进度：`scoreCount/expectedJudges`，无当前表演时 `—`；
  - 评委席位：`assigned/expected`，详情显示最低席位；
  - HOLD 轮次：存在 HOLD 的轮次数。
- 当前有表演时展示 `DonutGauge`（评分进度）；否则展示席位就绪。
- 保留现有指挥条文字、进度条、轮次导航和动作链接。

### 4.2 现场事故脉冲

- `IncidentSummary` 的“未解决”文案改为 `StatusPulse`（danger），保留事故标题列表与 `data-testid`。
- 不改变查询、模式或权限。

### 4.3 收口

- 全量 web 测试、workspace check、结构门禁、文档校验。
- 现有 Live/Judge/E2E 行为不变；不做额外截图基线，避免 CI 环境差异。

## 5. Test architecture

- **Contracts / 契约**：不新增或修改 contract；Live 只消费现有 `LiveState`。
- **Consumers / 消费者**：Live 指挥条、Live 事故摘要；不新增数据消费者或读模型。
- **Lifecycle / 生命周期**：纯展示；无生命周期边、终态写保护或 mode 写入。
- **Adapters / 适配器**：不新增 contract adapter；使用现有 Live 组件测试。
- **Fault / 故障**：无会话、无当前表演、席位置零、HOLD、已结束活动；图表显示 `—`/0% 或隐藏，不阻断命令。
- **Anti-bloat / 反膨胀**：复用 M1 原语；只增强现有指挥条与事故卡，不新建页面或数据域。
- **Why existing tests are insufficient / 现有测试为何不足**：现有 Live 测试断言指挥条文字与动作，不覆盖新增指标、评分/席位环和事故脉冲；本次补充展示契约断言。
- **Gates / 门禁**：`pnpm -C plus --filter @artflow-plus/web test`、`web check`、`pnpm -C plus run check`、`uv run pytest tests/gates -q`、`check_docs.ps1`，以及 `pnpm -C plus --filter @artflow-plus/web test:e2e`（CI 运行；本地需要 PostgreSQL）。注意 `live-judge.spec.ts` 用 `not.toContainText("HOLD")` 判断关闭会话后不产生假 HOLD，因此指标标签不能包含裸 "HOLD"。无 schema 变更，不跑 `schema:check`。

## 6. 验收

- 指挥条指标在评分中、无会话、HOLD、已结束四种状态下正确显示。
- 事故摘要保留未解决数量与标题，视觉状态明确。
- 现有 Live 测试、全量 web 测试、类型检查、结构门禁、文档校验通过。
- 无后端文件改动。
