# 2026-12-04 功能扩充候选：架构修正轮次

- **Status**: assessment（用于讨论，不是最终路线）
- **Date**: 2026-12-04
- **输入**: [市场扫描](2026-12-04-feature-expansion-market-scan.md)、[Organization 设计](../specs/2026-12-04-organization-foundation-design.md)、[Workflow 设计](../specs/2026-12-04-workflow-automation-design.md)
- **方法**: 原始候选 → 去重 → 映射现有 Capability → 用架构不变量筛选 → 排序

## Round 0：原始候选

40 项，来自 pretix / Indico / eventyay / Cvent / Whova / Sessionize /
Award Force / OpenWater / start.gg / Challonge / Tabbycat / 自动化平台。
清单见市场扫描 §3。

## Round 1：去重与合并

合并后得到 22 个候选组：

| # | 候选组 | 合并自 |
| --- | --- | --- |
| 1 | Organization Workspace | 组织、成员、角色、邀请、停用、配额 |
| 2 | 共享模板与资产 | 模板、评分板、表单、资源库 |
| 3 | 组织级报表与审计 | 跨活动报表、审计查看器、使用量 |
| 4 | SSO / 身份联合 | SSO、OIDC、SCIM |
| 5 | CfP / 投稿生命周期 | CfP、条件表单、代理提交、共同讲者 |
| 6 | 多轮评审与入围 | 多轮评估、shortlist、决策邮件 |
| 7 | 盲审与利益冲突 | 盲审、双盲、字段隐藏、COI、回避 |
| 8 | 评分质量 | 校准、异常评分、反馈、审计矩阵 |
| 9 | 赛制格式 | 单/双败、循环、Swiss、两阶段、FFA |
| 10 | 种子与配对 | 种子、池、bye、自动分组、冲突避免 |
| 11 | 排名与 tiebreak | Median-Buchholz、去极值、归一化 |
| 12 | 争议与申诉 | 争议状态机、申诉、裁决、审计 |
| 13 | 多会场与房间 | 多 room、容量、冲突检测 |
| 14 | 日程体验 | 个人议程、日历导出、提醒、服务性日程 |
| 15 | 讲者/工作人员任务 | 截止日、提醒、任务模板 |
| 16 | 签到亭与离线 | kiosk、离线签到、同步恢复 |
| 17 | 徽章/票据打印 | 徽章设计、PDF、打印队列 |
| 18 | 站点/直播/解说 | 站点、直播、解说、外部嵌入 |
| 19 | Webhook / 只读 API | Webhook、REST/GraphQL、事件订阅 |
| 20 | 自动化规则 | 内置规则、触发/条件/动作、运行记录 |
| 21 | 多语言与可访问性 | 界面/公开页 i18n、WCAG、声明 |
| 22 | 论文集/ proceedings | 论文排版、DOI、长期归档 |

## Round 2：映射现有 Capability

| 候选组 | 归属 | 结论 |
| --- | --- | --- |
| 1 组织 | 新 Platform Foundation（ADR-0058） | 先做 M1 |
| 2 共享模板 | 新 org-scoped 资源 + 现有 release | 依赖组织 |
| 3 组织报表 | analytics 读模型扩展 | 依赖组织 |
| 4 SSO | identity/platform | 独立，可后做 |
| 5 CfP | registration + questionnaire + materials + review | 不新造“投稿系统”；用 capability 组合 |
| 6 多轮评审 | competition/evaluation | 扩展现有回合/评审，不复制 |
| 7 盲审/COI | competition/evaluation + materials | 扩展现有评审字段与权限 |
| 8 评分质量 | competition/evaluation + analytics | 扩展现有评分事实与投影 |
| 9 赛制 | competition | 扩展，不改活动根 |
| 10 种子/配对 | competition + grouping | 扩展，不新 Capability |
| 11 排名/tiebreak | competition | 扩展编译规则与 resolution |
| 12 争议/申诉 | 新 lifecycle（可独立 Capability） | 需要单独 ADR |
| 13 多会场 | resources + schedule | 扩展现有资源/排期 |
| 14 日程体验 | schedule + portal + notifications | 扩展读模型 |
| 15 任务 | tasks | 扩展现有任务模板 |
| 16 签到亭/离线 | attendance + web/ops | 扩展，注意离线存储 |
| 17 徽章/打印 | 导出 + public/print | 扩展受控导出 |
| 18 站点/直播 | publishing/portal | 扩展，避免变成 CMS |
| 19 Webhook/API | platform foundation | 需要契约与鉴权 |
| 20 自动化 | Workflow（W1/W2） | 先 W1 内置规则 |
| 21 i18n/a11y | web/platform | 持续工程，不单独立项 |
| 22 论文集 | archive/export | 后置，避免排版系统 |

## Round 3：架构不变量筛选

每个候选必须通过以下检查，否则降级或拒绝：

1. **单一写路径**：动作必须是命令，带 receipt/audit/fact/outbox；不能直接改表。
2. **Release 冻结**：赛制、评分、问卷、排期、材料规则必须编译进不可变 release；
   不能有“运行时可变默认”。
3. **组织边界**：跨活动/共享资产必须先有 Organization；不能先做“全局共享”。
4. **模式隔离**：评分/赛制/签到变化必须支持 test/rehearsal/formal；不能污染正式
   事实。
5. **可测试性**：每个候选必须能写出生命周期、并发、故障与恢复用例；写不出就
   不做。
6. **反膨胀**：优先扩展现有 capability；新 capability 必须证明现有组合无法
   表达。
7. **权限与审计**：新动作必须有明确的组织/活动授权和审计字段。

筛选结果：

| 候选 | 结果 | 原因 |
| --- | --- | --- |
| 9 赛制格式 | **Adopt（P0）** | 直接扩展 competition；最符合 ArtFlow 身份 |
| 10 种子/配对 | **Adopt（P0）** | 与赛制同批；扩展 grouping |
| 8 评分质量 | **Adopt（P0）** | 评审深度是差异化；扩展现有评分 |
| 7 盲审/COI | **Adopt（P0）** | 与评分质量同批；字段与权限扩展 |
| 11 排名/tiebreak | **Adopt（P0）** | 赛制的一部分；编译期规则 |
| 12 争议/申诉 | **Adopt（P1）** | 需要独立生命周期与 ADR |
| 5 CfP | **Adapt（P1）** | 用 registration+questionnaire+materials+review 组合，不新系统 |
| 6 多轮评审 | **Adapt（P1）** | 扩展现有回合与评审，不复制 |
| 1 组织 | **Adopt（M1）** | 前置基础 |
| 2 共享模板 | **Defer（M1 后）** | 依赖组织与 release 引用 |
| 3 组织报表 | **Defer（M1 后）** | 依赖组织 |
| 4 SSO | **Defer（M1 后）** | 平台能力，单独 ADR |
| 13 多会场 | **Adapt（P1）** | 扩展现有 resources/schedule |
| 14 日程体验 | **Adapt（P2）** | 读模型与通知；不新系统 |
| 15 任务 | **Adapt（P2）** | 扩展现有 tasks |
| 16 签到亭/离线 | **Adapt（P2）** | 扩展 attendance；先做在线 kiosk |
| 17 徽章/打印 | **Adapt（P2）** | 扩展受控导出；不做设计器 |
| 18 站点/直播 | **Defer（P3）** | 先做公开页增强，不做 CMS/直播平台 |
| 19 Webhook/API | **Adopt（P2）** | 组织稳定后做只读 API + Webhook |
| 20 自动化 | **Adopt（W1）** | 先内置规则，再 W2 自定义 |
| 21 i18n/a11y | **Continuous** | 持续工程，纳入每个改动 |
| 22 论文集 | **Reject（现在）** | 排版/DOI 不是当前优势 |
| 支付/订单/CRM/营销 | **Reject** | 不是 ArtFlow 的身份 |
| BPMN/插件市场/原生 App | **Reject（现在）** | 维护成本高，收益未证明 |

## Round 4：排序

### P0（与 Organization/Workflow 并行，核心纵深）

1. 赛制格式：单败、双败、循环、Swiss、两阶段/小组、FFA。
2. 种子与配对：池、bye、自动分组、冲突避免。
3. 排名与 tiebreak：Median-Buchholz、去极值、归一化、manual override。
4. 评分质量：评委校准、异常评分提示、评分审计矩阵、评委反馈。
5. 盲审与 COI：字段隐藏、利益冲突声明与回避。
6. 争议与申诉：独立生命周期，先做“提交 → 审查 → 裁决 → 记录”。

### P1（Organization 之后）

- CfP 组合：条件问卷、代理提交、共同讲者、多轮评审、决策邮件。
- 多会场与房间：容量、冲突检测、跨活动资源。
- 共享模板/评分板/表单；组织报表；SSO。

### P2（Workflow/Integration 之后）

- W1 内置自动化 + W2 自定义。
- 只读 API + Webhook；邮件/日历/Slack。
- 个人议程、提醒、签到亭、徽章打印。
- 公开页增强、嵌入、PWA。

### P3 / 暂不做

- 论文集排版、直播平台、原生 App、支付/订单、CRM、插件市场、图形化 BPMN。

## 关键取舍

- **不做“大而全的 CMS”**：公开页只做活动展示、结果、文章、嵌入；不抢 WordPress。
- **不做“通用表单平台”**：问卷是报名/评审的一部分，不独立成产品。
- **不做“支付平台”**：票务只保留凭证与签到，不碰订单/退款/发票。
- **赛制与评分为先**：它们与 ArtFlow 的 authority/audit/recovery 强相关，是
  最难被表单平台替代的部分。
- **组织与工作流是前置**：没有组织边界，共享模板和跨活动报表会变成全局污染；
  没有工作流，CfP/提醒/晋级会继续靠手工。

## 下一步

1. 先把 P0 中“赛制格式 + 种子/配对 + tiebreak”写成一个独立 spec，复用
   competition/grouping 的生命周期与 release 编译。
2. 再写“评分质量 + 盲审/COI”spec，明确评分事实、投影与审计。
3. 争议/申诉单独 ADR，避免把裁决塞进评分命令。
4. 所有 P0 都必须有 test/rehearsal/formal 隔离与故障注入用例；写不出用例的
   候选不进入实现。
