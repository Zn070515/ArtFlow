# Tournament 格式纵深：双败、循环、Swiss 与两阶段

- **Status**: proposed
- **Date**: 2026-12-04
- **Scope**: 扩展现有 Tournament 设计（2026-11-18）的赛制、种子/配对与 tiebreak；
  不改评分事实、发布语义与活动生命周期
- **基线**: [Tournament 对阵/复合分/Teams 设计](2026-11-18-tournament-bracket-design.md)
- **相关**: [功能扩充路线图](../plans/2026-12-04-feature-expansion-roadmap.md)、[候选修正](../analysis/2026-12-04-feature-expansion-architecture-rounds.md)

## 0. 结论

1. **不新造第二套赛事引擎。** 继续使用 `tournament_bracket` / `tournament_match`
   / `tournament_side`，在现有单败与挑战赛之上扩展格式。
2. **格式是编译后的规则。** `format`、回合数、积分、tiebreak、晋级数随 release
   冻结；运行中不能改规则。
3. **`tournament_match` 从“固定树”泛化为“有向比赛图”。** 双败需要胜者/败者
   两个去向；循环/Swiss 不需要固定 `next_match`，而是按轮配对。
4. **排名是派生物，不是新事实源。** RR/Swiss 的积分榜由已 decided 的比赛计算；
   发布前生成带 fingerprint 的 `tournament_standing_snapshot`，reopen 会使其 stale。
5. **首发不做 best-of-N 与 FFA。** 它们分别需要“局”与“多边比赛”模型，先列为
   non-goals。

## 1. 架构修正轮次

### Round 1：直接把 `mode` 扩成四个值

- 单败的 `next_match_id` 假设“每个 match 只有一个后继”；双败中一场比赛同时把
  胜者送入胜者组、败者送入败者组，无法表达。
- RR/Swiss 没有固定树，事先无法为每场生成 `next_match`。
- 结论：需要把 match 关系从单链改为显式的 winner/loser 去向与轮次。

### Round 2：新增独立 standings 表作为权威

- 如果 standings 是独立事实，reopen 一场比赛就要同时修正 standings、审计、
  发布与归档；等于引入第二套结果源。
- 结论：standings 必须是投影/快照，权威仍是 decided matches；发布时冻结快照并
  记录 fingerprint。

### Round 3：把 FFA 与 best-of-N 一并做

- FFA 需要多边 match（当前只有 side_a/side_b），best-of-N 需要“局”聚合；
  两者都会改变 match 生命周期与评分单元。
- 结论：首发不做；先完成双败/RR/Swiss/两阶段，证明模型可扩展。

### Round 4：首发范围

| 格式 | 决定 | 理由 |
| --- | --- | --- |
| 单败 | 已有设计 | 基线 |
| 挑战赛 | 已有设计 | 基线 |
| 双败 | **Adopt** | 只需扩展去向与 grand final reset |
| 循环（单/双循环） | **Adopt** | 配对 + 积分榜 |
| Swiss | **Adopt** | 按轮配对 + 积分榜 + tiebreak |
| 两阶段（小组→淘汰） | **Adopt** | 组合现有格式，增加阶段边界 |
| FFA | Defer | 需要多边 match |
| best-of-N | Defer | 需要“局”实体 |

## 2. 领域模型

### 2.1 定义扩展

```ts
type TournamentFormat =
  | "elimination"          // 单败（已有）
  | "challenge"            // 挑战赛（已有）
  | "double_elimination"   // 新增
  | "round_robin"          // 新增
  | "swiss"                // 新增
  | "group_stage";         // 新增：group → final stage

interface TournamentDefinition {
  schemaVersion: 1;
  format: TournamentFormat;
  sides: "participant" | "team";
  seeding: "manual" | "advancement" | "registration";
  scoring: MatchScoring;           // 复用已有 performance/composite
  thirdPlace?: boolean;
  // round_robin / swiss
  rounds?: number;                 // Swiss 轮数；RR 可省略（由人数推导）
  points?: { win: number; draw: number; bye: number };
  tiebreaks?: readonly TiebreakRule[];
  // group_stage
  group?: {
    format: "round_robin" | "swiss";
    groupSize: number;
    advancePerGroup: number;
  };
  final?: {
    format: "elimination" | "double_elimination";
    size: number;
  };
  // double_elimination
  grandFinalReset?: boolean;
}

type TiebreakRule =
  | "median_buchholz"
  | "head_to_head"
  | "score_difference"
  | "score_for";
```

编译期校验：

- `format` 与字段匹配；RR/Swiss 不允许 `thirdPlace`；
- `rounds` 在 Swiss 下至少 `ceil(log2(participants))`，上限 32；
- `points` 为非负整数，win > draw；
- `tiebreaks` 不重复，至少包含一个确定性规则；
- `group_stage` 的 `groupSize * groups` 覆盖参赛数，`advancePerGroup` 合理；
- `grandFinalReset` 只允许双败；
- 所有规则随 release 冻结。

### 2.2 Match 图扩展

`tournament_match` 增加：

```text
round_no        integer not null        -- 轮次序号（Swiss/RR/双败）
pool_no         integer null            -- 小组/池
winner_next_match_id / winner_next_slot
loser_next_match_id  / loser_next_slot  -- 双败
is_reset        boolean default false   -- 双败 grand final reset
```

- 单败：`winner_next_*` 使用原 `next_match_id` 语义；`loser_next_*` 为空。
- 双败：胜者进胜者组，败者进败者组；败者组决赛胜者进 grand final；若
  `grandFinalReset` 且败者组冠军赢下第一场 grand final，则通过 `is_reset`
  的额外一场决定冠军。
- RR/Swiss：不设置 `next_match_*`；每轮结束时由配对命令生成下一轮。
- 小组赛：`pool_no` 标识小组；阶段结束后按 `advancePerGroup` 生成淘汰赛
  sides。

### 2.3 配对记录

```text
tournament_pairing
  id, bracket_id, round_no, algorithm_version, fingerprint
  pairs jsonb           -- [{ matchKey, sideA, sideB, bye? }]
  created_by, created_at
```

- 配对是命令产物，必须带算法版本与输入 fingerprint；
- 同 `(bracket, round_no)` 只能有一个有效配对；重新配对必须先 reopen 该轮；
- 配对输入：当前 standings、已交手记录、种子、bye 历史。

### 2.4 积分榜快照

```text
tournament_standing_snapshot
  id, activity_id, bracket_id, status('ready'|'confirmed'|'stale')
  rows jsonb           -- [{ sideId, played, wins, draws, losses, points, tiebreak... }]
  input_fingerprint, revision, confirmed_by, confirmed_at
```

- 由 decided matches 计算；不是事实源；
- 发布前必须 `confirm`，记录 fingerprint；
- 任一相关 match reopen / decide / void，快照标记 stale；
- publishing 只消费 confirmed 且未 stale 的 snapshot。

## 3. 生命周期与命令

### 3.1 阶段

```text
draft → locked → running → completed
                   │
                   └── round.pair（RR/Swiss）→ 下一轮
```

- `lock` 校验格式、seeding、参赛数、阶段计划；
- RR：lock 时生成全部轮次配对（或按轮生成，二选一；建议一次生成并固定）；
- Swiss：lock 时生成第 1 轮；后续每轮由 `tournament.round.pair` 生成；
- 双败：lock 时生成胜者/败者图与 reset 场；
- 两阶段：先完成 group 阶段并确认 standings，再生成 final stage。

### 3.2 命令

| 命令 | 作用 |
| --- | --- |
| `tournament.bracket.lock` | 扩展为格式校验与图生成 |
| `tournament.round.pair` | RR/Swiss 生成下一轮配对 |
| `tournament.match.open/lock/decide/decide_tie` | 复用已有生命周期 |
| `tournament.standing.confirm` | 冻结积分榜快照 |
| `tournament.match.reopen` | 级联作废下游与 standings |
| `tournament.bracket.cancel` | 取消未完成比赛 |

### 3.3 平局与 tiebreak

- 单场平局仍走 `decide_tie`，必须显式选择胜者与原因；
- RR/Swiss 积分相同的 side 按 `tiebreaks` 顺序排序；
- `median_buchholz` 使用对手积分的中位数；数据不足时退回下一规则；
- 最终仍相同则 `status = hold`，必须人工决定名次；不得用 ID/时间戳/随机数；
- 所有人工决定写审计，并进入 standings snapshot 的输入 fingerprint。

## 4. 与现有 Competition 的关系

- 内部评分单元继续复用 `competition_round`，`kind = "bracket"`；本次不改变
  评分、panel、score fact 与 lock 语义。
- 普通轮次查询继续过滤 `kind = "bracket"`；
- `tournament_standing_snapshot` 只消费已 locked/confirmed 的比赛结果；
- 发布仍由 `publishing` 确认；tournament 只提供候选与快照；
- test/rehearsal/formal 隔离沿用现有 execution session；standings 与 bracket
  按 mode 分区（如尚未分区，需要在本设计中补上）。

## 5. UI 与读模型

- 双败：胜者组/败者组/决赛三栏视图；reset 场单独标记；
- RR/Swiss：轮次表 + 积分榜 + tiebreak 明细；
- 两阶段：小组榜 → 淘汰图；
- Ops：配对、人工决定、reopen、confirm standings；
- 公开：只读 bracket/standings；不显示未确认或 stale 快照。

## 6. 测试架构

- **Contracts / capabilities**：扩展 `tournament` 定义与生命周期；不新增评分
  capability；`competition_round.kind` 作为桥。
- **Consumers / read models**：bracket 图、standings、公开页、Ops、publishing、
  archive；`graph:check` 零未解析边。
- **Lifecycle / terminal guards**：round 配对不可重复；decided 后不可直接改分；
  reopen 级联；standings stale；completed 后结构不可变。
- **Mode isolation**：bracket、standings、publish 在 test/rehearsal/formal 下
  隔离；正式结果只来自 formal。
- **Adapters**：复用 tournament adapter；新增双败/RR/Swiss 场景，使用真实
  PostgreSQL 与真实命令路径。
- **Fault / recovery**：配对时并发 decide、reopen 下游已 decided、standings
  快照 stale、bye 与退赛、grand final reset、两阶段晋级人数不足。
- **Why existing tests are insufficient**：现有设计只覆盖单败/挑战；没有多轮
  配对、积分榜、双败去向、reset 与 tiebreak。
- **Anti-bloat**：一个 match 图 + 一个 standings 投影；不为每种格式复制命令、
  页面或评分表。
- **Gates**：`pnpm run check`、`pnpm run test`、`schema:check`、`graph:check`、
  `uv run pytest tests/gates -q`、Tournament E2E。

## 7. 排期与依赖

1. 先完成已接受设计的 Slice 2（单败 bracket core）与 Slice 3（判定语义）。
2. 本设计作为 Slice 4：双败 → RR → Swiss → 两阶段；每步独立可验收。
3. best-of-N 与 FFA 另开设计，不进入本里程碑。

## 8. 待确认

- RR 配对是一次性生成还是逐轮生成？
- Swiss 的 bye 规则与最低轮数是否固定为标准公式？
- `median_buchholz` 之外还需要哪些 tiebreak？
- 双败 grand final reset 是默认开启还是可选？
- standings snapshot 是否进入 archive 包，作为正式证据的一部分？
