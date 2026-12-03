import type { StatItem } from "./types.js";

export interface StatStripProps {
  readonly items: readonly StatItem[];
}

export function StatStrip({ items }: StatStripProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无统计</p>;
  }

  return (
    <dl className="stat-strip">
      {items.map((item) => (
        <div className="stat-strip__item" key={item.key}>
          <dt className="stat-strip__label">{item.label}</dt>
          <dd className="stat-strip__value">{item.value}</dd>
          {item.detail === undefined ? null : (
            <dd className="stat-strip__detail">{item.detail}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}
