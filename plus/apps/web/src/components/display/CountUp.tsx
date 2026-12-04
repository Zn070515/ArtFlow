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
  // Start at the real value: a live metric must never flash 0 while the
  // entrance animation runs. Only later updates are counted.
  const [current, setCurrent] = useState(value);
  const previous = useRef(value);

  useEffect(() => {
    if (reduced) {
      setCurrent(value);
      previous.current = value;
      return;
    }
    const from = previous.current;
    if (from === value) {
      setCurrent(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - start) / durationMs);
      const next = from + (value - from) * progress;
      previous.current = next;
      setCurrent(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [durationMs, reduced, value]);

  return <span>{format(current)}</span>;
}
