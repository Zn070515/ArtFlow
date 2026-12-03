import type { ReactNode } from "react";

export interface SectionHeaderProps {
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
}

export function SectionHeader({ title, description, children }: SectionHeaderProps) {
  return (
    <div className="section-header">
      <div>
        <h2 className="section-header__title">{title}</h2>
        {description === undefined ? null : (
          <p className="section-header__description">{description}</p>
        )}
      </div>
      {children === undefined ? null : <div>{children}</div>}
    </div>
  );
}
