# 功能扩充路线图（Organization 之后）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Organization + Workflow 基础上，按“核心纵深优先、周边能力后置”的顺序扩充功能，避免把 ArtFlow 做成通用 CMS、支付平台或表单平台。

**Architecture:** 赛制/评分/问卷/排期规则继续编译进不可变 release；所有动作走单一命令路径；跨活动能力依赖 Organization；自动化依赖 Workflow 的独立 inbox 与事件契约。

**Tech Stack:** TypeScript、Fastify/Kysely、PostgreSQL、React 19、TanStack Query/Router、Vitest、Playwright。

**输入文档:**
- [市场扫描](../analysis/2026-12-04-feature-expansion-market-scan.md)
- [架构修正轮次](../analysis/2026-12-04-feature-expansion-architecture-rounds.md)
- [Organization 设计](../specs/2026-12-04-organization-foundation-design.md)
- [Workflow 设计](../specs/2026-12-04-workflow-automation-design.md)

---

## Test architecture

- **Contracts / capabilities**：赛制扩展、评分质量、争议/申诉、CfP 组合、只读
  API/Webhook；优先扩展现有 `competition`、`grouping`、`materials`、`schedule`、
  `tasks`、`attendance`、`publishing`，不复制模板。
- **Consumers / read models**：Live 回合/排名、公开赛果、Ops 风险/报表、评审
  终端、导出/归档；`graph:check` 零未解析边。
- **Lifecycle / terminal guards**：赛制回合锁定、申诉终态、COI 回避、盲审字段
  生命周期、CfP 多轮入围；终态后写入保护。
- **Mode isolation**：所有赛制/评分变化在 test/rehearsal/formal 下隔离；正式
  结果只来自 formal。
- **Adapters**：复用现有 competition adapter；新增赛制/申诉适配器时保持
  “构造状态、执行命令、读取状态、声明约束”四件事，不复制模板。
- **Fault / recovery**：回合锁定后并发评分、申诉与结果发布竞态、COI 变更、
  盲审字段泄漏、Webhook 重试、离线签到恢复。
- **Why existing tests are insufficient**：现有测试覆盖单赛制回合与单命令，不覆盖
  多阶段赛制、评委反馈加权、申诉状态机与跨活动资源。
- **Anti-bloat**：不为每种赛制复制一套页面/命令；赛制是编译后的规则，不是新
  Activity 类型。
- **Gates**：`pnpm run check`、`pnpm run test`、`schema:check`、`graph:check`、
  `uv run pytest tests/gates -q`、相关 Web E2E。

---

## 阶段 0：前置（已规划）

- [ ] Organization M0/M1（ADR-0058）
- [ ] Workflow W1 内置规则

在组织边界与工作流契约稳定前，不开始跨活动共享、组织报表与自定义自动化。

## 阶段 1：赛制纵深（P0）

### 1.1 赛制格式

设计：[2026-12-04-tournament-formats-design.md](../specs/2026-12-04-tournament-formats-design.md)

- [ ] 单败 / 挑战赛（已在 2026-11-18 设计中）。
- [ ] 双败 / 循环 / Swiss / 两阶段的编译规则。
- [ ] 回合生成、配对、bye、晋级/淘汰、锁定与纠错。
- [ ] FFA 与 best-of-N 暂缓，先证明比赛图与 standings 模型可扩展。
- [ ] 赛制模拟（rehearsal）与正式执行分离。

### 1.2 种子与配对

- [ ] 种子、池、自动分组、冲突避免、重新平衡。
- [ ] 手动调整必须走命令并留审计。

### 1.3 排名与 tiebreak

- [ ] Median-Buchholz、去极值、归一化、手动 override。
- [ ] 规则随 release 冻结；结果可解释。

**Exit:** 至少两种赛制在真实 E2E 中跑通；锁定后并发写入被拒绝。

## 阶段 2：评审质量（P0）

### 2.1 评委校准与反馈

- [ ] 评委反馈加权、异常评分提示、评分审计矩阵。
- [ ] 反馈与正式评分分离，不能反向改写事实。

### 2.2 盲审与利益冲突

- [ ] 字段隐藏、盲审/双盲、COI 声明与回避。
- [ ] 评委只能看到被指派且未冲突的材料。

### 2.3 多轮评审与入围

- [ ] 多轮 shortlist、决策邮件、评审进度。
- [ ] 复用 competition 回合与 materials，不新造投稿系统。

**Exit:** 盲审字段不会出现在评委读模型、导出或日志；COI 回避有负例。

## 阶段 3：争议与申诉（P1）

- [ ] 独立生命周期：提交 → 审查 → 裁决 → 记录。
- [ ] 与结果发布/锁定竞态：裁决前禁止发布，或发布后走新版本。
- [ ] 审计、通知与归档证据。

**Exit:** 申诉不能直接改评分事实；裁决产生新事实或新版本。

## 阶段 4：CfP 组合（P1）

- [ ] 条件问卷、代理提交、共同讲者。
- [ ] 多轮评审与决策邮件。
- [ ] 复用 registration/questionnaire/materials/review。

**Exit:** 一套 CfP 不需要新 Capability；所有字段与材料仍受 release 约束。

## 阶段 5：集成与自动化（P2）

- [ ] 只读 API + Webhook（组织作用域、签名、重试）。
- [ ] 邮件/日历/Slack 通知。
- [ ] W2 自定义自动化（在 W1 证明后）。

## 阶段 6：现场与体验（P2/P3）

- [ ] 多会场/房间冲突检测。
- [ ] 个人议程、日历导出、提醒。
- [ ] 在线签到亭、徽章打印；离线签到后置。
- [ ] PWA 与公开页增强。

## 建议顺序

```text
M0/M1 Organization
      ↓
W1 Workflow 内置规则
      ↓
赛制格式 + 种子/配对 + tiebreak（并行评审质量）
      ↓
争议/申诉
      ↓
CfP 组合
      ↓
Webhook/API + W2 自动化
      ↓
现场体验（多会场、kiosk、徽章、PWA）
```

## 衡量指标

| 指标 | 目标 |
| --- | --- |
| 赛制覆盖 | 至少 3 种赛制可由普通组织者配置 |
| 评审质量 | 盲审/COI/校准在生产使用 |
| 自动化 | W1 三条规则稳定运行 |
| 组织留存 | 同一组织在活动结束后继续使用 |
| 证据完整 | 每个正式结果都可追溯到 release、评分、裁决与归档 |

## 反模式

- 为每个赛制复制页面或命令；
- 把申诉做成“直接改分”；
- 把 CfP 做成第二套表单/材料系统；
- 在组织边界前做全局共享模板；
- 为集成先做插件 SDK；
- 用页面数量或 Capability 数量衡量进度。
