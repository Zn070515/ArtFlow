import type { HeatmapCell } from "./types.js";

export interface HeatmapProps {
  readonly rows: readonly string[];
  readonly columns: readonly string[];
  readonly cells: readonly HeatmapCell[];
  readonly ariaLabel: string;
}

export function Heatmap({ rows, columns, cells, ariaLabel }: HeatmapProps) {
  if (rows.length === 0 || columns.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无数据</p>;
  }

  const lookup = new Map(cells.map((cell) => [`${cell.row}\u0000${cell.column}`, cell]));

  return (
    <table className="heatmap" aria-label={ariaLabel}>
      <caption className="sr-only">{ariaLabel}</caption>
      <thead>
        <tr>
          <th scope="col"> </th>
          {columns.map((column) => <th key={column} scope="col">{column}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row}>
            <th scope="row">{row}</th>
            {columns.map((column) => {
              const cell = lookup.get(`${row}\u0000${column}`);
              const missing = cell === undefined;
              const value = missing ? "无数据" : String(cell.value);
              return (
                <td
                  key={column}
                  className={`heatmap__cell--${missing ? "neutral" : cell.tone ?? "neutral"}`}
                  aria-label={`${row} ${column} ${value}`}
                >
                  {missing ? "—" : cell.value}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
