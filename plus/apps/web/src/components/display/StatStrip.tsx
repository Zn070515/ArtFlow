import { CountUp } from "./CountUp.js";
import type { StatItem } from "./types.js";

export interface StatStripProps {
  readonly items: readonly StatItem[];
  /** Count numeric values when they change; strings like "1/2" stay literal. */
  readonly animate?: boolean;
}

export function StatStrip({ items, animate = false }: StatStripProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无统计</p>;
  }

  return (
    <dl className="stat-strip">
      {items.map((item) => (
        <div className="stat-strip__item" key={item.key}>
          <dt className="stat-strip__label">{item.label}</dt>
          <dd className="stat-strip__value">
            {animate && /^\d+$/.test(item.value) ? <CountUp value={Number(item.value)} /> : item.value}
          </dd>
          {item.detail === undefined ? null : (
            <dd className="stat-strip__detail">{item.detail}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}
