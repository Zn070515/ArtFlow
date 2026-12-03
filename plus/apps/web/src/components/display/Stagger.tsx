import { Children, type CSSProperties, type ReactNode } from "react";

export interface StaggerProps {
  readonly children: ReactNode;
}

export function Stagger({ children }: StaggerProps) {
  return (
    <div className="stagger">
      {Children.toArray(children).map((child, index) => (
        <div
          key={typeof child === "object" && child !== null && "key" in child ? String(child.key) : index}
          style={{ "--stagger-index": index } as CSSProperties}
        >
          {child}
        </div>
      ))}
    </div>
  );
}
