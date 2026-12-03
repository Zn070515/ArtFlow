import type { PodiumEntry } from "./types.js";

export interface PodiumProps {
  readonly entries: readonly PodiumEntry[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

/** Input order and ranks come from the server's confirmed snapshot; never compute them here. */
export function Podium({
  entries,
  ariaLabel,
  valueFormat = String,
}: PodiumProps) {
  if (entries.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无获奖信息</p>;
  }

  return (
    <ol className="display-podium" aria-label={ariaLabel}>
      {entries.map((entry) => (
        <li className="display-podium__entry" key={entry.key} data-rank={entry.rank}>
          <span className="display-podium__rank">第 {entry.rank} 名</span>
          <strong>{entry.label}</strong>
          {entry.value === undefined ? null : (
            <span className="display-podium__value">{valueFormat(entry.value)}</span>
          )}
          {entry.detail === undefined ? null : (
            <span className="timeline__meta">{entry.detail}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
