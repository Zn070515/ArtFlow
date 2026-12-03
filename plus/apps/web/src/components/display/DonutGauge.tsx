import { arc as d3Arc } from "d3-shape";

export interface DonutGaugeProps {
  readonly value: number;
  readonly max?: number;
  readonly label: string;
  readonly size?: number;
  readonly valueFormat?: (ratio: number) => string;
}

export function DonutGauge({
  value,
  max = 100,
  label,
  size = 120,
  valueFormat = (ratio) => `${Math.round(ratio * 100)}%`,
}: DonutGaugeProps) {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const radius = size / 2;
  const thickness = Math.max(8, size * 0.1);
  const shape = d3Arc<{ startAngle: number; endAngle: number }>()
    .innerRadius(radius - thickness)
    .outerRadius(radius)
    .cornerRadius(6);
  const progress = shape({ startAngle: 0, endAngle: ratio * Math.PI * 2 }) ?? "";
  const formatted = valueFormat(ratio);

  return (
    <div className="donut-gauge" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={`${label} ${formatted}`}
      >
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={thickness}
        />
        <path
          d={progress}
          fill="var(--chart-1)"
          transform={`translate(${radius} ${radius})`}
        />
      </svg>
      <span className="donut-gauge__value">{formatted}</span>
    </div>
  );
}
