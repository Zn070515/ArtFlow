import type { LegendItem } from "./types.js";

export interface DataLegendProps {
  readonly items: readonly LegendItem[];
}

export function DataLegend({ items }: DataLegendProps) {
  return (
    <ul className="data-legend">
      {items.map((item) => (
        <li className="data-legend__item" key={item.key}>
          <span
            className={`data-legend__swatch data-legend__swatch--${item.tone}`}
            aria-hidden="true"
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
