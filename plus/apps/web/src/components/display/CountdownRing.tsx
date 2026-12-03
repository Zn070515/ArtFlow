import { useEffect, useRef, useState } from "react";

export interface CountdownRingProps {
  readonly target: string;
  readonly label: string;
  readonly size?: number;
  readonly now?: () => number;
  readonly windowMs?: number;
}

function formatRemaining(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  if (totalSeconds >= 86_400) return `${Math.floor(totalSeconds / 86_400)}天`;
  if (totalSeconds >= 3_600) {
    const hours = Math.floor(totalSeconds / 3_600);
    const minutes = Math.floor((totalSeconds % 3_600) / 60);
    return `${hours}时${String(minutes).padStart(2, "0")}分`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Presentational countdown. It never gates registration, voting, or publication;
 * the client clock may drift from the server.
 */
export function CountdownRing({
  target,
  label,
  size = 120,
  now = Date.now,
  windowMs = 3_600_000,
}: CountdownRingProps) {
  const targetTime = Date.parse(target);
  const valid = Number.isFinite(targetTime);
  const [current, setCurrent] = useState(() => now());
  const nowRef = useRef(now);

  useEffect(() => {
    nowRef.current = now;
  }, [now]);

  useEffect(() => {
    if (!valid) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") setCurrent(nowRef.current());
    }, 1000);
    const onVisible = (): void => setCurrent(nowRef.current());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [valid]);

  if (!valid) {
    return <p className="chart-frame__empty" role="status">时间未确定</p>;
  }

  const remaining = targetTime - current;
  const started = remaining <= 0;
  const ratio = started
    ? 1
    : Math.max(0, Math.min(1, 1 - remaining / Math.max(1, windowMs)));
  const radius = size / 2;
  const thickness = Math.max(8, size * 0.1);
  const circumference = 2 * Math.PI * (radius - thickness / 2);

  return (
    <div className="countdown-ring" style={{ width: size, height: size }} role="timer" aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={thickness}
        />
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          transform={`rotate(-90 ${radius} ${radius})`}
        />
      </svg>
      <span className="countdown-ring__label">
        <span className="countdown-ring__value">
          {started ? "已开始" : formatRemaining(remaining)}
        </span>
        <span className="countdown-ring__caption">{label}</span>
      </span>
    </div>
  );
}
