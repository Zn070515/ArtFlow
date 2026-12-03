import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export interface AmbientCardBinding {
  readonly ref: React.RefObject<HTMLDivElement | null>;
  readonly onPointerEnter: () => void;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  readonly onPointerLeave: () => void;
}

export function useAmbientCard(): AmbientCardBinding {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const frame = useRef<number | null>(null);
  const point = useRef({ x: 0.5, y: 0.5 });

  const paint = useCallback((): void => {
    frame.current = null;
    const node = ref.current;
    if (node === null) return;
    node.style.setProperty("--pointer-x", `${point.current.x * 100}%`);
    node.style.setProperty("--pointer-y", `${point.current.y * 100}%`);
    if (reduced) {
      node.style.setProperty("--tilt-x", "0deg");
      node.style.setProperty("--tilt-y", "0deg");
      return;
    }
    node.style.setProperty("--tilt-x", `${(0.5 - point.current.y) * 4}deg`);
    node.style.setProperty("--tilt-y", `${(point.current.x - 0.5) * 4}deg`);
  }, [reduced]);

  useEffect(() => () => {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
  }, []);

  return {
    ref,
    onPointerEnter: () => {
      ref.current?.classList.add("is-hovering");
    },
    onPointerMove: (event) => {
      if (reduced || event.pointerType === "touch") return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      point.current = {
        x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
      };
      if (frame.current === null) frame.current = window.requestAnimationFrame(paint);
    },
    onPointerLeave: () => {
      const node = ref.current;
      if (node === null) return;
      node.classList.remove("is-hovering");
      node.style.setProperty("--pointer-x", "50%");
      node.style.setProperty("--pointer-y", "50%");
      node.style.setProperty("--tilt-x", "0deg");
      node.style.setProperty("--tilt-y", "0deg");
    },
  };
}
