import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";

import type { Tone } from "./types.js";

export interface SparklineProps {
  readonly values: readonly number[];
  readonly label: string;
  readonly width?: number;
  readonly height?: number;
  readonly tone?: Exclude<Tone, "info">;
}

export function Sparkline({
  values,
  label,
  width = 180,
  height = 44,
  tone = "accent",
}: SparklineProps) {
  if (values.length < 2) {
    return <p className="chart-frame__empty" role="status">暂无趋势数据</p>;
  }

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const low = minimum === maximum ? minimum - 1 : minimum;
  const high = minimum === maximum ? maximum + 1 : maximum;
  const x = scaleLinear().domain([0, values.length - 1]).range([2, width - 2]);
  const y = scaleLinear().domain([low, high]).range([height - 4, 4]);
  const path = line<number>()
    .x((_, index) => x(index))
    .y((value) => y(value))(values) ?? "";

  return (
    <svg
      className={`sparkline sparkline--${tone}`}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
