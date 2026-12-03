import type { ChartDatum } from "./types.js";

export interface StackedBarProps {
  readonly segments: readonly ChartDatum[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

export function StackedBar({
  segments,
  ariaLabel,
  valueFormat = String,
}: StackedBarProps) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  if (total <= 0) {
    return <p className="chart-frame__empty" role="status">暂无数据</p>;
  }

  return (
    <div>
      <div className="stacked-bar" role="img" aria-label={ariaLabel}>
        {segments.map((segment) => (
          <span
            key={segment.key}
            className={`stacked-bar__segment stacked-bar__segment--${segment.tone ?? "accent"}`}
            style={{ width: `${(Math.max(0, segment.value) / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="sr-only">
        {segments.map((segment) => (
          <li key={segment.key}>{segment.label} {valueFormat(segment.value)}</li>
        ))}
      </ul>
    </div>
  );
}
