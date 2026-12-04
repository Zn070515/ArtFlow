# 2026-12-04 功能扩充市场扫描

- **Status**: research（原始候选，尚未做架构筛选）
- **Date**: 2026-12-04
- **Method**: 公开产品文档/功能页 + 本项目能力对照；不修改代码
- **配套文档**: [候选功能与架构修正](2026-12-04-feature-expansion-architecture-rounds.md)、[扩充路线图](../plans/2026-12-04-feature-expansion-roadmap.md)

## 0. 结论

成熟活动/赛事产品的“大”不在页面数量，而在四个纵深：

1. **组织与治理**：组织、团队、角色、共享资产、跨活动报表；
2. **流程纵深**：投稿/评审/多轮筛选、候补、自动提醒、跨系统集成；
3. **赛制纵深**：Swiss、循环、双败、多阶段、种子/分组、判分校准、争议与申诉；
4. **现场纵深**：多会场、房间、冲突检测、签到/徽章、离线与降级、实时记分。

ArtFlow 已有：报名、问卷、材料、比赛、分组、投票、票务、签到、排期、资源、
任务、事故、发布、归档、团队。缺口主要在“组织长期使用”“赛制/评审深度”
“现场韧性”和“集成/自动化”。

## 1. 对照产品

| 产品 | 定位 | 值得参考的纵深 |
| --- | --- | --- |
| pretix | 票务/组织 | Organizer → Team → 事件权限、跨活动报表、REST API、Webhook、插件 |
| Indico | 会议/学术 | Call for Abstracts、摘要评审、论文评审、拖拽日程、房间预订、多格式导出 |
| eventyay | 开源活动 | 票务、CfP、讲者、日程编辑、签到、徽章、视频、插件 |
| Cvent | 商业活动 | 复杂报名路径、审批/候补/替换、议程、签到/徽章、动态分组、报表 |
| Whova | 参会体验 | 个人议程、日历同步、通知、社交/匹配、离线、签到亭 |
| Sessionize | CfP/讲者 | 条件表单、代理提交、评估计划、拖拽日程、冲突检测、公开嵌入 |
| Award Force | 评奖 | 加权评分板、盲审、利益冲突、评分审计矩阵、多轮入围 |
| OpenWater | 投稿/评奖 | 多轮评审、盲审/双盲、资格规则、自动预筛、委员会权限、批量下载 |
| start.gg | 电竞赛事 | 单/双败、循环、Swiss、FFA、种子、分组、签到、站点/直播、GraphQL API |
| Challonge | 轻量赛事 | 单/双败、循环、Swiss、两阶段、种子、Median-Buchholz |
| Tabbycat | 辩论赛事 | 评委反馈加权、MPJ、评委义务池、配对与积分 |
| Airtable / Zapier | 自动化 | Trigger → Action、条件分支、Webhook、运行记录、失败重试 |

## 2. 功能矩阵

| 领域 | 候选能力 | 已在 ArtFlow | 市场证据 |
| --- | --- | --- | --- |
| 组织治理 | 组织/团队/角色、成员邀请、共享模板/资产、组织报表、SSO | 无组织模型 | pretix Teams、eventyay Teams、Cvent Enterprise |
| 投稿/CfP | 条件表单、代理提交、共同讲者、多轮评估、批量下载 | 报名/问卷/材料 | Indico、Sessionize、OpenWater |
| 评审深度 | 加权评分板、盲审、双盲、利益冲突、评分审计矩阵、多轮入围、评委反馈 | 评分/纠错/结果 | Award Force、OpenWater、Tabbycat |
| 赛制深度 | 单/双败、循环、Swiss、两阶段/小组、FFA、种子/池、自动配对、bye、tiebreak | 回合/分组/晋级 | start.gg、Challonge、Tabbycat |
| 现场纵深 | 多会场/房间、冲突检测、签到亭、徽章打印、离线模式、站点/直播、降级 | 排期/资源/签到/Live | Cvent、Whova、start.gg、eventyay |
| 日程体验 | 个人议程、日历导出、提醒、讲者任务、服务性日程 | 排期/任务 | Sessionize、Whova、Cvent |
| 自动化 | 触发/条件/动作、提醒、Webhook、Slack/邮件、运行记录 | outbox/任务/邮件 | Airtable/Zapier、pretix Webhook |
| 公开与归档 | 站点/SEO、嵌入、文章、论文集、归档证据、导出 | 公开页/文章/归档 | Indico、Cvent、eventyay |
| 集成/API | REST/GraphQL、Webhook、SSO、日历、LMS/CRM、支付 | 导出/嵌入/实时 | pretix、start.gg、OpenWater |
| 平台 | 多语言、可访问性、可观测、备份、审计、特性开关 | 部分具备 | 通用 |

## 3. 原始候选（未筛选）

**组织与治理**
1. 组织工作区（成员、角色、邀请、停用）
2. 组织级活动日历与跨活动报表
3. 共享模板、评分板、表单、资源库
4. 组织级审计查看器
5. SSO / OIDC / SCIM（后两项更晚）
6. 组织级配额与使用量

**投稿与评审**
7. Call for Abstracts / CfP 独立于报名
8. 条件问卷与代理提交
9. 共同讲者/共同作者
10. 多轮评审与入围名单
11. 盲审 / 双盲 / 字段隐藏
12. 利益冲突声明与回避
13. 评分审计矩阵与评委反馈
14. 评委校准与异常评分提示
15. 资格规则与自动预筛
16. 批量下载材料/论文
17. 评语模板与决策邮件

**赛制**
18. 单败 / 双败 / 循环 / Swiss / 两阶段 / FFA
19. 种子、池、自动分组、bye
20. 自动配对与冲突避免
21. tiebreak 规则（Median-Buchholz 等）
22. 赛制模拟与预演
23. 手动调整与审计
24. 争议/申诉状态机
25. 评分归一化/去极值

**现场与日程**
26. 多会场、房间、容量、冲突检测
27. 拖拽日程与发布版本
28. 个人议程、日历导出、提醒
29. 讲者/工作人员任务与截止日
30. 签到亭、离线签到、同步恢复
31. 徽章/票据打印
32. 站点/直播/解说集成
33. 现场事故与 HOLD/恢复（已有）
34. 设备/网络降级演练

**公开与集成**
35. 公开站点构建器与 SEO
36. 论文集/ proceedings
37. Webhook 与只读 API
38. Slack/邮件/日历集成
39. 嵌入式组件（部分已有）
40. 数据导入/导出模板

**平台**
41. 多语言（界面与公开页）
42. 可访问性审计与声明
43. 可观测性与容量报表
44. 备份/恢复演练自动化
45. 特性开关与灰度

## 4. 明确不建议现在做

- 支付、订单、发票、退款、库存（pretix/Cvent 的核心，不是 ArtFlow 的身份）。
- CRM、营销自动化、赞助商销售。
- 图形化 BPMN、任意脚本、插件市场。
- 原生移动 App（先用 PWA/响应式）。
- 完整论文集排版系统（先做受控导出与归档证据）。

## 5. 研究来源

- pretix Features：<https://pretix.eu/about/en/features/admin>
- pretix Teams：<https://docs.pretix.eu/guides/teams/>
- Indico Features：<https://getindico.io/features/>
- eventyay Docs：<https://docs.eventyay.com/getting-started/what-is-eventyay.html>
- Cvent Features：<https://www.cvent.com/en/event-management-software/features>
- Whova Overview：<https://whova.com/pages/whova-overview/>
- Sessionize Features：<https://sessionize.com/features>
- Award Force Judging：<https://awardforce.com/features/judging-suite-features/vip-judging/>
- OpenWater Awards：<https://openwater.com/awards-software/>
- start.gg Help：<https://help.start.gg/article/online-event-check-in>
- Challonge：<https://challonge.com/>
- Tabbycat adjudicator feedback：<https://tabbycatdebate.github.io/tabbycat/features/adjudicator-feedback/>
- Airtable automations：<https://support.airtable.com/articles/9647308341-using-zapier-to-integrate-airtable-with-other-services>
