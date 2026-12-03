import { BarSeries, ChartFrame, StatStrip } from "../display/index.js";
import { CAPABILITY_LABELS, label } from "../format/labels.js";
import { Badge } from "../ui/Badge.js";

export interface CompileDiagnosticIssue {
  readonly code: string;
  readonly message: string;
  readonly path: string;
}

export function compileIssues(details: unknown): readonly CompileDiagnosticIssue[] | null {
  if (!Array.isArray(details)) return null;
  if (details.length === 0) return [];
  const issues = details.filter(
    (item): item is CompileDiagnosticIssue =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { code?: unknown }).code === "string" &&
      typeof (item as { message?: unknown }).message === "string" &&
      typeof (item as { path?: unknown }).path === "string",
  );
  return issues.length === details.length ? issues : null;
}

function diagnosticBucket(path: string): { readonly key: string; readonly label: string } {
  const segments = path.split(".");
  const raw = segments[0] === "capabilities"
    ? segments[1] ?? path
    : segments[0] ?? path;
  const friendly = label(CAPABILITY_LABELS, raw);
  return { key: raw, label: friendly === "—" ? raw : friendly };
}

export function CompileDiagnostics({
  issues,
}: {
  readonly issues: readonly CompileDiagnosticIssue[];
}) {
  const counts = new Map<string, { readonly label: string; value: number }>();
  for (const issue of issues) {
    const bucket = diagnosticBucket(issue.path);
    const current = counts.get(bucket.key);
    counts.set(bucket.key, {
      label: bucket.label,
      value: (current?.value ?? 0) + 1,
    });
  }
  const data = [...counts].map(([key, entry]) => ({
    key,
    label: entry.label,
    value: entry.value,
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
