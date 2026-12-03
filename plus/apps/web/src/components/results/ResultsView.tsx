import type { CSSProperties } from "react";

import type { PublicAward, PublicDecision, PublicResults } from "../../api/public-results.js";
import { StatStrip, StatusPulse } from "../display/index.js";

export function formatReleasedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

function scoreText(decision: PublicDecision): string {
  return decision.unit === "percent" ? `${decision.score}%` : decision.score;
}

function contestantName(decision: PublicDecision): string {
  return decision.contestantName ??
    (decision.unit === "percent" ? decision.contestantId : `选手 ${decision.rank}`);
}

function Podium({ decisions }: { readonly decisions: readonly PublicDecision[] }) {
  const top = [...decisions].sort((left, right) => left.rank - right.rank).slice(0, 3);
  if (top.length < 3) return null;
  // Visual order is 2-1-3; the DOM keeps the real ranking order for readers.
  const visual = [top[1], top[0], top[2]].filter((item): item is PublicDecision => item !== undefined);
  return (
    <ol className="podium" aria-label="前三名">
      {visual.map((decision) => (
        <li className={`podium__place podium__place--${decision.rank}`} key={`podium-${decision.contestantId}`}>
          <span className="podium__rank" aria-hidden="true">{String(decision.rank).padStart(2, "0")}</span>
          <strong className="podium__name">{contestantName(decision)}</strong>
          <span className="podium__score">{scoreText(decision)}</span>
          <span className="sr-only">第 {decision.rank} 名</span>
        </li>
      ))}
    </ol>
  );
}

function supportsSiblingIndex(): boolean {
  return typeof CSS !== "undefined" && CSS.supports("animation-delay: calc(sibling-index() * 0.1s)");
}

function RankRow({
  decision,
  index,
  fallbackSiblingIndex,
}: {
  readonly decision: PublicDecision;
  readonly index: number;
  readonly fallbackSiblingIndex: boolean;
}) {
  const champion = decision.rank === 1;
  const style = fallbackSiblingIndex
    ? ({ "--sibling-index": index + 1 } as CSSProperties)
    : undefined;
  return (
    <li className={champion ? "rank-row is-champion" : "rank-row"} style={style}>
      <span className="rank-number" aria-hidden="true">
        {String(decision.rank).padStart(2, "0")}
      </span>
      <span className="rank-contestant">{contestantName(decision)}</span>
      <span className="rank-score">{scoreText(decision)}</span>
      <span className="sr-only">
        第 {decision.rank} 名，{contestantName(decision)}，
        {decision.unit === "percent" ? scoreText(decision) : `${decision.score} 分`}
      </span>
    </li>
  );
}

function AwardChips({ awards }: { readonly awards: readonly PublicAward[] }) {
  if (awards.length === 0) return null;
  return (
    <ul className="award-list" aria-label="奖项">
      {awards.map((award) => (
        <li className="award-chip" key={`${award.award}-${award.contestantId}`}>
          <span className="award-name">{award.award}</span>
          <span className="award-owner">{award.contestantName ?? "选手"}</span>
        </li>
      ))}
    </ul>
  );
}

export function ResultsView({ data }: { readonly data: PublicResults }) {
  const fallbackSiblingIndex = !supportsSiblingIndex();
  const decisionCount = data.results.reduce((sum, result) => sum + result.decisions.length, 0);
  const awardCount = data.results.reduce((sum, result) => sum + result.awards.length, 0);
  const stats = [
    { key: "stages", label: "赛段", value: String(data.results.length) },
    { key: "decisions", label: "获奖名次", value: String(decisionCount) },
    ...(awardCount > 0 ? [{ key: "awards", label: "奖项", value: String(awardCount) }] : []),
  ];
  return (
    <article className="results">
      <header className="results-hero">
        <p className="eyebrow">OFFICIAL RESULTS · 正式赛果</p>
        <h1 className="display results-title">{data.activityTitle}</h1>
      </header>
      <section className="results-summary" aria-label="赛果概览">
        <StatusPulse tone="success" label="正式赛果" />
        <StatStrip items={stats} />
      </section>
      {data.results.map((result) => (
        <section className="result-stage" key={result.releaseId}>
          <div className="stage-head">
            <h2>{result.publicTitle}</h2>
            <time dateTime={result.releasedAt}>{formatReleasedAt(result.releasedAt)}</time>
          </div>
          <Podium decisions={result.decisions} />
          <ol className="rank-list">
            {result.decisions.map((decision, index) => (
              <RankRow
                decision={decision}
                index={index}
                fallbackSiblingIndex={fallbackSiblingIndex}
                key={`${decision.rank}-${decision.contestantId}`}
              />
            ))}
          </ol>
          <AwardChips awards={result.awards} />
        </section>
      ))}
    </article>
  );
}
