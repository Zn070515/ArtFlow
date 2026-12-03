import type { RankItem } from "./types.js";

export interface RankBarsProps {
  readonly items: readonly RankItem[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

/** Input order is the server's confirmed order; never re-sort here. */
export function RankBars({
  items,
  ariaLabel,
  valueFormat = String,
}: RankBarsProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无排名</p>;
  }

  const maximum = Math.max(1, ...items.map((item) => item.value));

  return (
    <ol className="rank-bars" aria-label={ariaLabel}>
      {items.map((item) => (
        <li className="rank-bars__row" key={item.key}>
          <span>{item.rank}</span>
          <span className="rank-bars__track">
            <span
              className="rank-bars__fill"
              style={{ display: "block", width: `${(item.value / maximum) * 100}%` }}
            />
          </span>
          <span>
            <span>{item.label}</span>
            <span className="rank-bars__value"> {valueFormat(item.value)}</span>
            {item.detail === undefined ? null : (
              <small className="timeline__meta"> {item.detail}</small>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
