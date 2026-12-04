import type { ActivityAnalyticsResponse } from "../../api/analytics.js";
import {
  BarSeries,
  ChartFrame,
  CountUp,
  DataLegend,
  DonutGauge,
  StackedBar,
  type ChartDatum,
  type Tone,
} from "../display/index.js";
import { AGGREGATE_STATUS_LABELS, label } from "../format/labels.js";
import { Card } from "../ui/Card.js";
import { describeRisk } from "./riskCatalog.js";

function statusSummary(values: Readonly<Record<string, number>>): string {
  const entries = Object.entries(values);
  return entries.length === 0
    ? "暂无记录"
    : entries.map(([status, count]) => `${label(AGGREGATE_STATUS_LABELS, status)} ${count}`).join(" · ");
}

function statusTone(status: string): Tone {
  if (["approved", "locked", "confirmed", "active", "released", "done", "resolved"].includes(status)) {
    return "success";
  }
  if (["submitted", "need_supplement", "needs_supplement", "open", "pending", "in_progress"].includes(status)) {
    return "warning";
  }
  if (["rejected", "missing", "blocked", "failed", "revoked", "stale"].includes(status)) {
    return "danger";
  }
  if (["withdrawn", "closed", "cancelled", "expired"].includes(status)) {
    return "neutral";
  }
  return "info";
}

function statusData(values: Readonly<Record<string, number>>): ChartDatum[] {
  return Object.entries(values).map(([status, value]) => ({
    key: status,
    label: label(AGGREGATE_STATUS_LABELS, status),
    value,
    tone: statusTone(status),
  }));
}

export function ActivityAnalyticsCard({
  analytics,
}: {
  readonly analytics: ActivityAnalyticsResponse;
}) {
  const registrationData = statusData(analytics.registration.byStatus);
  const materialData = statusData(analytics.materialChecks.byStatus);
  const capabilities = analytics.activity.enabledCapabilities;
  const hasRegistration = capabilities.includes("registration");
  const hasMaterials = capabilities.includes("materials");
  const hasCompetition = capabilities.includes("competition");

  return (
    <Card className="activity-analytics-card">
      <div className="activity-analytics-header">
        <div>
          <h2 className="ui-card__title">准备度与活动统计</h2>
        </div>
        <span className="analytics-readonly">只读汇总</span>
      </div>
      <div className="analytics-stat-grid">
        <div className="analytics-stat"><span>报名总数</span><strong><CountUp value={analytics.registration.total} /></strong><small>{statusSummary(analytics.registration.byStatus)}</small></div>
        <div className="analytics-stat"><span>必交材料待处理</span><strong><CountUp value={analytics.materialChecks.requiredNotApproved} /></strong><small>{statusSummary(analytics.materialChecks.byStatus)}</small></div>
        <div className="analytics-stat"><span>有效票数</span><strong><CountUp value={analytics.voting.validBallots} /></strong><small>{analytics.voting.sessions.total} 个投票场次</small></div>
        <div className="analytics-stat"><span>锁定回合</span><strong>{analytics.competition.rounds.locked}/{analytics.competition.rounds.total}</strong><small>{statusSummary(analytics.competition.rounds.byState)}</small></div>
        <div className="analytics-stat"><span>当前赛果发布</span><strong><CountUp value={analytics.publishing.resultReleases.byStatus.active ?? 0} /></strong><small>{statusSummary(analytics.publishing.resultReleases.byStatus)}</small></div>
        <div className="analytics-stat"><span>当前归档包</span><strong><CountUp value={analytics.archive.currentPackages} /></strong><small>历史版本 {analytics.archive.totalPackages}</small></div>
      </div>
      {hasRegistration || hasMaterials || hasCompetition ? (
        <div className="analytics-charts">
          {hasRegistration ? (
            <ChartFrame
              title="报名状态"
              summary={statusSummary(analytics.registration.byStatus)}
              empty={analytics.registration.total === 0}
              emptyLabel="还没有报名"
            >
              <BarSeries ariaLabel="报名状态分布" data={registrationData} />
            </ChartFrame>
          ) : null}
          {hasMaterials ? (
            <ChartFrame
              title="材料状态"
              summary={statusSummary(analytics.materialChecks.byStatus)}
              empty={analytics.materialChecks.total === 0}
              emptyLabel="还没有材料记录"
            >
              <StackedBar ariaLabel="材料状态分布" segments={materialData} />
              <DataLegend
                items={materialData.map((datum) => ({
                  key: datum.key,
                  label: datum.label,
                  tone: datum.tone ?? "neutral",
                }))}
              />
            </ChartFrame>
          ) : null}
          {hasCompetition ? (
            <ChartFrame
              title="回合就绪"
              summary={`${analytics.competition.rounds.locked}/${analytics.competition.rounds.total} 个回合已锁定`}
              empty={analytics.competition.rounds.total === 0}
              emptyLabel="还没有比赛回合"
            >
              <DonutGauge
                value={analytics.competition.rounds.locked}
                max={analytics.competition.rounds.total}
                label="回合就绪"
                size={112}
              />
            </ChartFrame>
          ) : null}
        </div>
      ) : null}
      <div className="analytics-attention">
        <h3>运营注意项</h3>
        {(() => {
          const riskActivity = {
            ...analytics.activity,
            publicCode: "",
          };
          const items = analytics.attention
            .map((item) => describeRisk(item.code, riskActivity, item.count))
            .filter((item): item is NonNullable<typeof item> => item !== null);
          if (items.length === 0) {
            return <p className="analytics-clear">当前没有由聚合事实生成的注意项。</p>;
          }
          return (
            <ul>
              {items.map((item) => (
                <li key={item.code}>
                  <span>{item.title}</span>
                  {item.count === undefined ? null : <strong>{item.count}</strong>}
                  <p className="analytics-attention-reason">{item.reason}</p>
                </li>
              ))}
            </ul>
          );
        })()}
      </div>
    </Card>
  );
}
