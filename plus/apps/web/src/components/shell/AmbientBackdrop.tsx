import { useEffect, useRef } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export function AmbientBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const frame = useRef<number | null>(null);
  const point = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => {
    if (reduced) return;
    const paint = (): void => {
      frame.current = null;
      const node = ref.current;
      if (node === null) return;
      node.style.setProperty("--spot-x", `${point.current.x * 100}%`);
      node.style.setProperty("--spot-y", `${point.current.y * 100}%`);
    };
    const onPointerMove = (event: PointerEvent): void => {
      point.current = {
        x: event.clientX / Math.max(1, window.innerWidth),
        y: event.clientY / Math.max(1, window.innerHeight),
      };
      if (frame.current === null) frame.current = window.requestAnimationFrame(paint);
    };
    window.addEventListener("pointermove", onPointerMove);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    };
  }, [reduced]);

  return (
    <div ref={ref} className="ambient-backdrop" aria-hidden="true">
      <span className="ambient-orb ambient-orb--one" />
      <span className="ambient-orb ambient-orb--two" />
      <span className="ambient-orb ambient-orb--three" />
      <span className="ambient-spotlight" />
      <span className="ambient-grain" />
    </div>
  );
}
