import type { TimelineItem } from "./types.js";

export interface TimelineProps {
  readonly items: readonly TimelineItem[];
  readonly ariaLabel: string;
  readonly currentKey?: string;
}

export function Timeline({ items, ariaLabel, currentKey }: TimelineProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无流程</p>;
  }

  return (
    <ol className="timeline" aria-label={ariaLabel}>
      {items.map((item) => (
        <li
          key={item.key}
          className="timeline__item"
          aria-current={item.key === currentKey ? "step" : undefined}
        >
          <span>
            <span className="timeline__label">{item.label}</span>
            {item.meta === undefined ? null : (
              <span className="timeline__meta"> · {item.meta}</span>
            )}
            {item.detail === undefined ? null : (
              <p className="timeline__meta">{item.detail}</p>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
