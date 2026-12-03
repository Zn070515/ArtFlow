import type { TimelineItem } from "./types.js";

export interface TimelineProps {
  readonly items: readonly TimelineItem[];
  readonly ariaLabel: string;
  readonly currentKey?: string;
  readonly className?: string;
}

export function Timeline({ items, ariaLabel, currentKey, className }: TimelineProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无流程</p>;
  }

  return (
    <ol className={["timeline", className].filter(Boolean).join(" ")} aria-label={ariaLabel}>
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
              <span className="timeline__detail">{item.detail}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
