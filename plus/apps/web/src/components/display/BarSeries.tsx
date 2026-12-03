import { scaleLinear } from "d3-scale";

import type { ChartDatum } from "./types.js";

export interface BarSeriesProps {
  readonly data: readonly ChartDatum[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

const WIDTH = 320;
const ROW_HEIGHT = 28;
const LABEL_WIDTH = 96;
const VALUE_WIDTH = 48;

export function BarSeries({
  data,
  ariaLabel,
  valueFormat = String,
}: BarSeriesProps) {
  if (data.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无数据</p>;
  }

  const values = data.map((datum) => datum.value);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const plotWidth = WIDTH - LABEL_WIDTH - VALUE_WIDTH;
  const x = scaleLinear()
    .domain([minimum, maximum === minimum ? minimum + 1 : maximum])
    .range([LABEL_WIDTH, LABEL_WIDTH + plotWidth]);
  const zero = x(0);

  return (
    <svg
      className="bar-series"
      viewBox={`0 0 ${WIDTH} ${data.length * ROW_HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
    >
      {data.map((datum, index) => {
        const top = index * ROW_HEIGHT;
        const valueX = x(datum.value);
        const left = Math.min(zero, valueX);
        const barWidth = Math.abs(valueX - zero);
        return (
          <g key={datum.key}>
            <text className="bar-series__label" x={0} y={top + 18}>{datum.label}</text>
            <rect
              className={`bar-series__fill--${datum.tone ?? "accent"}`}
              x={left}
              y={top + 6}
              width={barWidth}
              height={16}
              rx={3}
            />
            <text className="bar-series__value" x={WIDTH} y={top + 18} textAnchor="end">
              {valueFormat(datum.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
