import { useEffect, useRef, useState } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export interface CountUpProps {
  readonly value: number;
  readonly durationMs?: number;
  readonly format?: (value: number) => string;
}

export function CountUp({
  value,
  durationMs = 420,
  format = (current) => String(Math.round(current)),
}: CountUpProps) {
  const reduced = useReducedMotion();
  const [current, setCurrent] = useState(reduced ? value : 0);
  const previous = useRef(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      setCurrent(value);
      previous.current = value;
      return;
    }
    const from = previous.current;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - start) / durationMs);
      setCurrent(from + (value - from) * progress);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        previous.current = value;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [durationMs, reduced, value]);

  return <span>{format(current)}</span>;
}
