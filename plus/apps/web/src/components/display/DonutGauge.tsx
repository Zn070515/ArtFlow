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
  const ringRadius = radius - thickness / 2;
  const circumference = 2 * Math.PI * ringRadius;
  // A stroke ring can transition its offset; an arc path cannot animate
  // smoothly when the value changes.
  const offset = circumference * (1 - ratio);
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
          r={ringRadius}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={thickness}
        />
        <circle
          className="donut-gauge__arc"
          cx={radius}
          cy={radius}
          r={ringRadius}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          style={{ strokeDashoffset: offset }}
          transform={`rotate(-90 ${radius} ${radius})`}
        />
      </svg>
      <span className="donut-gauge__value">{formatted}</span>
    </div>
  );
}
