import type { ReactNode } from "react";

export interface ChartFrameProps {
  readonly title: string;
  readonly description?: string;
  readonly summary: string;
  readonly empty?: boolean;
  readonly emptyLabel?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

export function ChartFrame({
  title,
  description,
  summary,
  empty = false,
  emptyLabel = "暂无数据",
  actions,
  children,
}: ChartFrameProps) {
  return (
    <figure className="chart-frame" aria-label={title}>
      <header className="chart-frame__header">
        <div>
          <h3 className="chart-frame__title">{title}</h3>
          {description === undefined ? null : (
            <p className="chart-frame__description">{description}</p>
          )}
        </div>
        {actions === undefined ? null : <div className="chart-frame__actions">{actions}</div>}
      </header>
      {empty ? (
        <p className="chart-frame__empty" role="status">{emptyLabel}</p>
      ) : (
        <div className="chart-frame__plot">{children}</div>
      )}
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
