import { useEffect, useRef, useState, type ReactNode } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export interface RevealProps {
  readonly children: ReactNode;
  readonly once?: boolean;
}

export function Reveal({ children, once = true }: RevealProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => reduced || typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    if (reduced || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const node = ref.current;
    if (node === null) return;
    let fallback = 0;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          window.clearTimeout(fallback);
          setVisible(true);
          if (once) observer.disconnect();
        } else if (!once) {
          setVisible(false);
        }
      }
    }, { rootMargin: "0px 0px -10% 0px" });
    observer.observe(node);
    // If the observer never fires (unsupported/buggy environment), reveal the
    // content anyway so a display enhancement can never hide real information.
    fallback = window.setTimeout(() => setVisible(true), 1500);
    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
    };
  }, [once, reduced]);

  return (
    <div ref={ref} className={`reveal ${visible ? "reveal--visible" : "reveal--hidden"}`}>
      {children}
    </div>
  );
}
