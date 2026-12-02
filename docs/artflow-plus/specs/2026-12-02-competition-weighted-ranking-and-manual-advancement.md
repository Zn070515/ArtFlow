# 竞赛加权总分、裁量晋级与结果来源

日期：2026-12-02
状态：已接受（实现中）

## 背景

三场真实活动的黑盒验收（2026-12-02）暴露了现有 `competition` 模型与真实赛制的差距：

- 院十佳「逐星」：`第一轮评委 30% + 第二轮评委 60% + 观众投票 10%`，第三轮 `第一阶段 60% + 本轮 40%`，第四轮 `第三轮 30% + 本轮 50% + 观众 20%`。
- 校十佳「旷野」：`第一轮 20% + 第二轮 30% + 第三轮 50%`；每组由评委决定直接晋级 0–2 人。
- 现有模型每轮独立取平均分，`advanceCount` 固定取前 N；投票只能单独发布占比，不能按权重并入总分。

验收还发现：投票结果可以被确认成任意发布阶段，包括「决赛十佳及冠亚季军」，导致仅凭 1 票就能公示正式赛果。

## 目标

1. 一轮的排名可以由「本轮评委分、前序回合总分、观众投票占比」按权重组成，权重合计为 1。
2. 回合按作品定义中的声明顺序执行，不再按 key 字母序。
3. 支持「现场按评委决定晋级」：`advanceMode = manual`，由工作人员在正式会话中显式选择晋级名单。
4. 发布阶段声明结果来源（`competition` / `vote`），确认命令只能来自匹配的来源。
5. 保持旧定义可编译：缺失 `ranking` 等价于 `[{ own, 1 }]`，缺失 `advanceMode` 等价于 `auto`，缺失 `source` 等价于 `competition`。

## 非目标

- 不引入组织级共享资源。
- 不实现报名名单的 CSV 批量导入（手动添加走现有 `registration.start` 通道）。
- 不改变评分事实、更正窗口、锁轮与平局裁决的既有语义。

## 模型

### 回合排名组件

```ts
interface CompetitionRankingComponent {
  source: "own" | "round" | "vote";
  roundKey?: string; // source = round 时必填，且必须是更早声明的回合
  weight: number;    // > 0，所有组件合计为 1
}
```

- `own`：当前回合的评委总分（保留 `average` / `drop_high_low`）。
- `round`：引用一个更早回合的当前排名快照总分；要求该快照为 `ready`、`sourceScoreVersion` 与该回合当前 `scoreVersion` 一致。
- `vote`：在生成排名时选择一场已关闭、同模式、`purpose = score_component` 的投票场次，取其百分比得分。
- 每个回合必须恰好有一个 `own` 组件；最多一个 `vote` 组件。
- 未知字段直接编译失败（此前 `weight` 会被静默保留但不生效）。

### 晋级

- `advanceMode = "auto"`：保持现有「取前 `advanceCount` 名」与平局裁决门禁。
- `advanceMode = "manual"`：`finalizeAdvancement` 必须携带 `advancedContestantIds`；名单必须是当前排名行的子集，可空；写入 `status = "manual"`。
- `advancement_decision.status` 检查约束新增 `manual`（迁移 `0041_manual_advancement`）。

### 结果来源

- `PublishingStageDefinition.source`：`competition`（默认）或 `vote`。
- `confirmStageResult` 拒绝 `vote` 阶段；`confirmVoteStageResult` 拒绝 `competition` 阶段。
- 总览/发布 UI 只把 `vote` 阶段展示为可确认的投票结果阶段。

## Test architecture（测试架构）

- **涉及的契约与能力**：`competition`（round definition、ranking、advancement）、`publishing`（stage source）、`voting`（score_component 场次与名单校验）、`contracts`（resolve/finalize body、advancement status、voting sessions purpose）。
- **受影响的消费者与读模型**：Live 回合配置与排名面板、异常处理面板、Ops 投票结果预览、发布状态、公开赛果；Consumer Graph 由 `graph:check` 复核，无新增路由或事件类型。
- **生命周期边界与模式隔离**：排名只能由锁定回合生成；前序快照、投票场次必须与当前 `mode` 一致；`finalizeAdvancement` 仍要求 `formal`；手动名单在排名 revision 变化后失效。
- **适配器**：沿用现有 `competition` 契约适配器与真实 PostgreSQL；恢复夹具新增 `advanceMode`、`ranking` 选项，不新增 mock。
- **故障与恢复路径**：投票场次缺失/未关闭/非计分用途/无有效票、前序回合未排名/有平局/分数已变、手动名单包含未知选手，分别返回可定位的 DomainError；修正评分后重新生成排名即可恢复。
- **为什么现有测试不够**：旧测试只覆盖单回合平均分与自动晋级，无法证明加权、投票并入、手动名单和阶段来源门禁；新增 `weightedScoreTotal` 单元测试、domain 编译测试、resolution 集成测试与投票发布夹具的 `source: "vote"`。
- **反臃肿决定（anti-bloat）**：扩展现有 `competition` 契约与编辑器，不新增能力或第二套评分系统；只新增一个迁移和一个纯函数。
- **聚焦门禁**：`pnpm run check`、domain/runtime/web 测试、`schema:check`、`graph:check`、`uv run pytest tests/gates -q`。

## 验收

- 用院十佳与校十佳的真实赛制重新走一遍 Studio 配置与 Live 排名，确认加权总分、投票并入、手动晋级与发布阶段来源在界面上可表达。
- 旧活动（无 `ranking` / `advanceMode` / `source`）仍可编译、发布、排名。
