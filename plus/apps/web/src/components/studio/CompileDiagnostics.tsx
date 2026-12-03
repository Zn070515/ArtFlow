import { BarSeries, ChartFrame, StatStrip } from "../display/index.js";
import { Badge } from "../ui/Badge.js";

export interface CompileDiagnosticIssue {
  readonly code: string;
  readonly message: string;
  readonly path: string;
}

export function compileIssues(details: unknown): readonly CompileDiagnosticIssue[] | null {
  if (!Array.isArray(details)) return null;
  const issues = details.filter(
    (item): item is CompileDiagnosticIssue =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { code?: unknown }).code === "string" &&
      typeof (item as { message?: unknown }).message === "string" &&
      typeof (item as { path?: unknown }).path === "string",
  );
  return issues.length === 0 ? null : issues;
}

export function CompileDiagnostics({
  issues,
}: {
  readonly issues: readonly CompileDiagnosticIssue[];
}) {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    counts.set(issue.path, (counts.get(issue.path) ?? 0) + 1);
  }
  const data = [...counts].map(([path, value]) => ({
    key: path,
    label: path,
    value,
    tone: "danger" as const,
  }));

  return (
    <div className="compile-diagnostics">
      <StatStrip
        items={[{ key: "issues", label: "编译问题", value: String(issues.length) }]}
      />
      <ChartFrame title="问题分布" summary={`${issues.length} 个编译问题`}>
        <BarSeries ariaLabel="编译问题分布" data={data} />
      </ChartFrame>
      <ul className="compile-diagnostics__list">
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${issue.path}-${index}`}>
            <Badge tone="danger">{issue.code}</Badge>
            <code>{issue.path}</code>
            <p>{issue.message}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
