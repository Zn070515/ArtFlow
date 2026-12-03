# Frontend Display Foundation (M1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the reusable display primitives (charts, media, motion, stat cards) that M2–M4 will compose, without touching backend authority or existing command paths.

**Architecture:** New pure-presentational components under `plus/apps/web/src/components/display/`. They receive prepared data only, never import `api/*`, never read route params, never check permissions. Charts use SVG plus `d3-scale`/`d3-shape`; motion uses CSS/Web Animations and the existing `useReducedMotion` hook.

**Tech Stack:** React 19, TypeScript strict, Vite, Vitest + Testing Library, `d3-scale`, `d3-shape`, existing CSS token layers.

**Spec:** [2026-12-03-frontend-display-richness-design.md](../specs/2026-12-03-frontend-display-richness-design.md)

**Scope guard:** M1 changes only frontend display code, CSS tokens, and the web package's own dependencies. It must not modify API routes, runtime services, contracts, migrations, or `app.ts`. Any backend change is out of scope and needs the spec's 6.2 exception gate.

---

## File Structure

Create:

```text
plus/apps/web/src/components/display/
  types.ts
  ChartFrame.tsx
  Sparkline.tsx
  BarSeries.tsx
  StackedBar.tsx
  DonutGauge.tsx
  Heatmap.tsx
  Timeline.tsx
  RankBars.tsx
  Podium.tsx
  StatStrip.tsx
  DataLegend.tsx
  SectionHeader.tsx
  CountdownRing.tsx
  PosterImage.tsx
  MediaPanel.tsx
  DocumentCard.tsx
  EditorialHero.tsx
  Reveal.tsx
  Stagger.tsx
  CountUp.tsx
  StatusPulse.tsx
  index.ts
  display.test.tsx
plus/apps/web/src/styles/display.css
```

Modify:

```text
plus/apps/web/src/styles/themes.css      (theme -> chart token mapping)
plus/apps/web/src/styles/scale.css       (motion tokens)
plus/apps/web/src/styles/global.css      (@import "./display.css")
plus/apps/web/package.json               (d3-scale, d3-shape, types)
```

Each component file has one responsibility. Tests live in one grouped `display.test.tsx` because these are pure primitives and the grouped file keeps the review surface small; page-level tests remain beside their pages in M2–M4.

---

### Task 1: Tokens, shared types, and `ChartFrame`

**Files:**
- Modify: `plus/apps/web/src/styles/themes.css`
- Modify: `plus/apps/web/src/styles/scale.css`
- Modify: `plus/apps/web/src/styles/global.css`
- Create: `plus/apps/web/src/styles/display.css`
- Create: `plus/apps/web/src/components/display/types.ts`
- Create: `plus/apps/web/src/components/display/ChartFrame.tsx`
- Create: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Add the chart palette and motion tokens**

Append to each theme block in `plus/apps/web/src/styles/themes.css`:

```css
    /* paper */
    --chart-1: #1d6f8f;
    --chart-2: #b25000;
    --chart-3: #1d7d34;
    --chart-4: #6b4fa1;
    --chart-5: #8a5a2b;
    --chart-6: #3f6f5f;
    --chart-grid: var(--p-neutral-250);
    --chart-axis: var(--p-neutral-500);
    --chart-positive: var(--p-green-600);
    --chart-warning: var(--p-amber-600);
    --chart-danger: var(--p-red-600);
```

```css
    /* graphite */
    --chart-1: #75c9ed;
    --chart-2: #e8b45a;
    --chart-3: #7ddba2;
    --chart-4: #b9a0e6;
    --chart-5: #d9a46a;
    --chart-6: #8fd0bd;
    --chart-grid: var(--p-graphite-500);
    --chart-axis: var(--p-graphite-200);
    --chart-positive: var(--p-green-400);
    --chart-warning: var(--p-amber-400);
    --chart-danger: var(--p-red-400);
```

```css
    /* afterglow (also :root fallback) */
    --chart-1: #75c9ed;
    --chart-2: #e8b45a;
    --chart-3: #7ddba2;
    --chart-4: #b9a0e6;
    --chart-5: #d9a46a;
    --chart-6: #8fd0bd;
    --chart-grid: var(--p-graphite-500);
    --chart-axis: var(--p-bone-muted);
    --chart-positive: var(--p-green-400);
    --chart-warning: var(--p-amber-300);
    --chart-danger: var(--p-red-300);
```

Append to `plus/apps/web/src/styles/scale.css` inside `:root`:

```css
    --motion-fast: 120ms;
    --motion-base: 220ms;
    --motion-slow: 420ms;
    --ease-standard: cubic-bezier(.2,.8,.2,1);
    --ease-emphasized: cubic-bezier(.2,.9,.1,1);
```

Add to `plus/apps/web/src/styles/global.css` with the other imports:

```css
@import "./display.css";
```

- [ ] **Step 2: Create `display.css` with the shared chart classes**

Create `plus/apps/web/src/styles/display.css`:

```css
@layer components {
  .chart-frame { margin: 0; display: grid; gap: var(--space-3); }
  .chart-frame__header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); }
  .chart-frame__title { margin: 0; font-size: var(--text-4); font-weight: var(--weight-semibold); line-height: var(--leading-tight); }
  .chart-frame__description { margin: var(--space-1) 0 0; color: var(--color-text-muted); font-size: var(--text-2); }
  .chart-frame__actions { flex: none; }
  .chart-frame__plot { min-width: 0; }
  .chart-frame__empty { margin: 0; padding: var(--space-4); border: 1px dashed var(--color-line); border-radius: var(--radius-3); color: var(--color-text-muted); font-size: var(--text-2); text-align: center; }

  .sparkline { width: 100%; max-width: 220px; height: auto; color: var(--chart-1); overflow: visible; }
  .sparkline--success { color: var(--chart-positive); }
  .sparkline--warning { color: var(--chart-warning); }
  .sparkline--danger { color: var(--chart-danger); }

  .bar-series { width: 100%; height: auto; overflow: visible; }
  .bar-series__label { fill: var(--color-text-muted); font-size: 11px; }
  .bar-series__value { fill: var(--color-text); font-size: 11px; font-variant-numeric: tabular-nums; }
  .bar-series__fill--accent { fill: var(--chart-1); }
  .bar-series__fill--success { fill: var(--chart-positive); }
  .bar-series__fill--warning { fill: var(--chart-warning); }
  .bar-series__fill--danger { fill: var(--chart-danger); }
  .bar-series__fill--info { fill: var(--chart-4); }
  .bar-series__fill--neutral { fill: var(--chart-axis); }

  .stacked-bar { display: flex; width: 100%; height: 14px; overflow: hidden; border-radius: var(--radius-pill); background: var(--color-line); }
  .stacked-bar__segment { height: 100%; }
  .stacked-bar__segment--accent { background: var(--chart-1); }
  .stacked-bar__segment--success { background: var(--chart-positive); }
  .stacked-bar__segment--warning { background: var(--chart-warning); }
  .stacked-bar__segment--danger { background: var(--chart-danger); }
  .stacked-bar__segment--info { background: var(--chart-4); }
  .stacked-bar__segment--neutral { background: var(--chart-axis); }

  .donut-gauge { display: inline-grid; place-items: center; position: relative; }
  .donut-gauge__value { position: absolute; font-size: var(--text-4); font-weight: var(--weight-semibold); font-variant-numeric: tabular-nums; }

  .heatmap { width: 100%; border-collapse: collapse; font-size: var(--text-2); }
  .heatmap th, .heatmap td { padding: var(--space-2); border: 1px solid var(--color-line); text-align: center; }
  .heatmap th { color: var(--color-text-muted); font-weight: var(--weight-medium); }
  .heatmap__cell--neutral { background: var(--color-surface-raised); }
  .heatmap__cell--accent { background: var(--color-surface-raised); background: color-mix(in srgb, var(--chart-1) 22%, transparent); }
  .heatmap__cell--success { background: var(--color-surface-raised); background: color-mix(in srgb, var(--chart-positive) 22%, transparent); }
  .heatmap__cell--warning { background: var(--color-surface-raised); background: color-mix(in srgb, var(--chart-warning) 28%, transparent); }
  .heatmap__cell--danger { background: var(--color-surface-raised); background: color-mix(in srgb, var(--chart-danger) 30%, transparent); }
  .heatmap__cell--info { background: var(--color-surface-raised); background: color-mix(in srgb, var(--chart-4) 22%, transparent); }

  .timeline { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
  .timeline__item { display: block; padding: var(--space-2) 0 var(--space-2) var(--space-3); border-left: 2px solid var(--color-line); }
  .timeline__item[aria-current="step"] { border-left-color: var(--chart-1); }
  .timeline__label { font-weight: var(--weight-medium); }
  .timeline__meta { color: var(--color-text-muted); font-size: var(--text-2); }

  .rank-bars { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
  .rank-bars__row { display: grid; grid-template-columns: 2.5rem 1fr auto; gap: var(--space-2); align-items: center; }
  .rank-bars__track { height: 10px; border-radius: var(--radius-pill); background: var(--color-line); overflow: hidden; }
  .rank-bars__fill { height: 100%; background: var(--chart-1); }
  .rank-bars__value { font-variant-numeric: tabular-nums; }

  .podium { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); align-items: end; }
  .podium__entry { display: grid; gap: var(--space-1); padding: var(--space-3); border: 1px solid var(--color-line); border-radius: var(--radius-4); background: var(--color-surface); }
  .podium__entry[data-rank="1"] { order: 2; border-color: var(--chart-2); }
  .podium__entry[data-rank="2"] { order: 1; }
  .podium__entry[data-rank="3"] { order: 3; }
  .podium__rank { color: var(--color-text-muted); font-size: var(--text-1); letter-spacing: 0.08em; }

  .stat-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--space-3); margin: 0; }
  .stat-strip__item { display: grid; gap: 2px; padding: var(--space-3); border: 1px solid var(--color-line); border-radius: var(--radius-3); }
  .stat-strip__label { color: var(--color-text-muted); font-size: var(--text-1); }
  .stat-strip__value { font-size: var(--text-4); font-weight: var(--weight-semibold); font-variant-numeric: tabular-nums; }
  .stat-strip__detail { color: var(--color-text-muted); font-size: var(--text-1); }

  .data-legend { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: var(--space-3); font-size: var(--text-2); }
  .data-legend__item { display: inline-flex; align-items: center; gap: var(--space-1); }
  .data-legend__swatch { width: 10px; height: 10px; border-radius: 2px; }
  .data-legend__swatch--accent { background: var(--chart-1); }
  .data-legend__swatch--success { background: var(--chart-positive); }
  .data-legend__swatch--warning { background: var(--chart-warning); }
  .data-legend__swatch--danger { background: var(--chart-danger); }
  .data-legend__swatch--info { background: var(--chart-4); }
  .data-legend__swatch--neutral { background: var(--chart-axis); }

  .countdown-ring { display: inline-grid; place-items: center; position: relative; }
  .countdown-ring__label { position: absolute; display: grid; place-items: center; text-align: center; gap: 2px; }
  .countdown-ring__value { font-size: var(--text-4); font-weight: var(--weight-semibold); font-variant-numeric: tabular-nums; }
  .countdown-ring__caption { color: var(--color-text-muted); font-size: var(--text-1); }

  .poster-image { position: relative; overflow: hidden; border-radius: var(--radius-4); background: var(--color-surface-raised); }
  .poster-image img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .poster-image__fallback { display: grid; place-items: center; width: 100%; height: 100%; color: var(--color-text-muted); font-size: var(--text-5); font-weight: var(--weight-semibold); }

  .media-panel { display: grid; gap: var(--space-2); }
  .media-panel audio, .media-panel video { width: 100%; border-radius: var(--radius-3); background: var(--color-page); }
  .document-card { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-3); border: 1px solid var(--color-line); border-radius: var(--radius-3); }
  .document-card a { color: var(--color-info); }

  .editorial-hero { display: grid; gap: var(--space-4); }
  .editorial-hero__body { display: grid; gap: var(--space-3); max-width: 60ch; }
  .editorial-hero__eyebrow { margin: 0; color: var(--color-text-muted); font-size: var(--text-1); letter-spacing: 0.08em; text-transform: uppercase; }
  .editorial-hero__title { margin: 0; font-family: var(--font-display); font-size: clamp(2rem, 5vw, var(--text-8)); line-height: var(--leading-tight); }
  .editorial-hero__description { margin: 0; color: var(--color-text-muted); font-size: var(--text-3); line-height: var(--leading-body); }
  .editorial-hero__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }

  .section-header { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-3); margin: 0 0 var(--space-3); }
  .section-header__title { margin: 0; font-size: var(--text-5); line-height: var(--leading-tight); }
  .section-header__description { margin: var(--space-1) 0 0; color: var(--color-text-muted); font-size: var(--text-2); }

  .reveal { opacity: 1; transform: none; }
  .reveal--hidden { opacity: 0; transform: translateY(8px); }
  .reveal--visible { opacity: 1; transform: none; transition: opacity var(--motion-base) var(--ease-standard), transform var(--motion-base) var(--ease-standard); }
  .stagger > * { animation-delay: calc(var(--stagger-index, 0) * 40ms); }
  .status-pulse { display: inline-flex; align-items: center; gap: var(--space-1); }
  .status-pulse::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: currentColor; animation: status-pulse 2s var(--ease-standard) infinite; }
  @keyframes status-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
  .status-pulse--success { color: var(--chart-positive); }
  .status-pulse--warning { color: var(--chart-warning); }
  .status-pulse--danger { color: var(--chart-danger); }
  .status-pulse--neutral { color: var(--chart-axis); }

  @media (prefers-reduced-motion: reduce) {
    .reveal--hidden, .reveal--visible { opacity: 1; transform: none; transition: none; }
    .stagger > * { animation-delay: 0ms; }
    .status-pulse::before { animation: none; }
  }
}
```

- [ ] **Step 3: Create shared display types**

Create `plus/apps/web/src/components/display/types.ts`:

```ts
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export interface ChartDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly tone?: Tone;
}

export interface StatItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly tone?: Tone;
}

export interface TimelineItem {
  readonly key: string;
  readonly label: string;
  readonly meta?: string;
  readonly detail?: string;
  readonly tone?: Tone;
}

export interface RankItem {
  readonly key: string;
  readonly rank: number;
  readonly label: string;
  readonly value: number;
  readonly detail?: string;
}

export interface PodiumEntry {
  readonly key: string;
  readonly rank: 1 | 2 | 3;
  readonly label: string;
  readonly value?: number;
  readonly detail?: string;
}

export interface LegendItem {
  readonly key: string;
  readonly label: string;
  readonly tone: Tone;
}

export interface HeatmapCell {
  readonly row: string;
  readonly column: string;
  readonly value: number;
  readonly tone?: Tone;
}
```

- [ ] **Step 4: Write the failing `ChartFrame` test**

Create `plus/apps/web/src/components/display/display.test.tsx` with the first test:

```tsx
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChartFrame } from "./ChartFrame.js";

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
});

describe("ChartFrame", () => {
  it("renders the title, summary and children", () => {
    render(
      <ChartFrame title="报名状态" summary="已通过 2 人" description="按状态汇总">
        <p>图表内容</p>
      </ChartFrame>,
    );

    expect(screen.getByRole("figure", { name: "报名状态" })).toBeInTheDocument();
    expect(screen.getByText("图表内容")).toBeInTheDocument();
    expect(screen.getByText("已通过 2 人")).toBeInTheDocument();
  });

  it("shows the empty state instead of the plot", () => {
    render(
      <ChartFrame title="材料" summary="没有材料记录" empty emptyLabel="还没有材料">
        <p>不应出现</p>
      </ChartFrame>,
    );

    expect(screen.getByText("还没有材料")).toBeInTheDocument();
    expect(screen.queryByText("不应出现")).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 5: Run the test and verify it fails**

Run:

```powershell
pnpm -C plus --filter @artflow-plus/web test -- ChartFrame
```

Expected: FAIL with a module-not-found or missing-export error for `./ChartFrame.js`.

- [ ] **Step 6: Implement `ChartFrame`**

Create `plus/apps/web/src/components/display/ChartFrame.tsx`:

```tsx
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
```

- [ ] **Step 7: Run the test and verify it passes**

Run:

```powershell
pnpm -C plus --filter @artflow-plus/web test -- ChartFrame
```

Expected: PASS, 2 tests.

- [ ] **Step 8: Install the chart dependencies**

Run from the repository root:

```powershell
pnpm -C plus --filter @artflow-plus/web add --save-exact d3-scale d3-shape
pnpm -C plus --filter @artflow-plus/web add -D --save-exact @types/d3-scale @types/d3-shape
```

Expected: `plus/apps/web/package.json` gains exact versions under `dependencies` / `devDependencies`; `plus/pnpm-lock.yaml` updates.

- [ ] **Step 9: Commit**

```powershell
git add plus/apps/web/package.json plus/pnpm-lock.yaml plus/apps/web/src/styles/themes.css plus/apps/web/src/styles/scale.css plus/apps/web/src/styles/global.css plus/apps/web/src/styles/display.css plus/apps/web/src/components/display/types.ts plus/apps/web/src/components/display/ChartFrame.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add display tokens and chart frame"
```

---

### Task 2: `Sparkline` and `BarSeries`

**Files:**
- Create: `plus/apps/web/src/components/display/Sparkline.tsx`
- Create: `plus/apps/web/src/components/display/BarSeries.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append to `display.test.tsx`:

```tsx
import { BarSeries } from "./BarSeries.js";
import { Sparkline } from "./Sparkline.js";

describe("Sparkline", () => {
  it("renders a labelled path", () => {
    render(<Sparkline values={[1, 3, 2, 4]} label="最近提交" />);

    const chart = screen.getByRole("img", { name: "最近提交" });
    expect(chart.querySelector("path")?.getAttribute("d")).toBeTruthy();
  });

  it("renders an empty state for fewer than two points", () => {
    render(<Sparkline values={[2]} label="最近提交" />);
    expect(screen.getByText("暂无趋势数据")).toBeInTheDocument();
  });
});

describe("BarSeries", () => {
  it("renders one labelled bar per datum", () => {
    render(
      <BarSeries
        ariaLabel="报名状态"
        data={[
          { key: "approved", label: "已通过", value: 2, tone: "success" },
          { key: "submitted", label: "待审核", value: 1, tone: "warning" },
        ]}
      />,
    );

    expect(screen.getByRole("img", { name: "报名状态" })).toBeInTheDocument();
    expect(screen.getByText("已通过")).toBeInTheDocument();
    expect(screen.getByText("待审核")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("renders an empty state when there is no data", () => {
    render(<BarSeries ariaLabel="报名状态" data={[]} />);
    expect(screen.getByText("暂无数据")).toBeInTheDocument();
  });

  it("renders negative values from the zero baseline", () => {
    const { container } = render(
      <BarSeries
        ariaLabel="净变化"
        data={[
          { key: "down", label: "下降", value: -2, tone: "danger" },
          { key: "up", label: "上升", value: 4, tone: "success" },
        ]}
      />,
    );

    const widths = Array.from(container.querySelectorAll("rect"))
      .map((rect) => rect.getAttribute("width"));
    expect(widths.every((width) => width !== null && Number(width) >= 0)).toBe(true);
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

Run:

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Sparkline BarSeries
```

Expected: FAIL for missing `Sparkline.tsx` / `BarSeries.tsx`.

- [ ] **Step 3: Implement `Sparkline`**

Create `plus/apps/web/src/components/display/Sparkline.tsx`:

```tsx
import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";

import type { Tone } from "./types.js";

export interface SparklineProps {
  readonly values: readonly number[];
  readonly label: string;
  readonly width?: number;
  readonly height?: number;
  readonly tone?: Exclude<Tone, "info">;
}

export function Sparkline({
  values,
  label,
  width = 180,
  height = 44,
  tone = "accent",
}: SparklineProps) {
  if (values.length < 2) {
    return <p className="chart-frame__empty" role="status">暂无趋势数据</p>;
  }

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const low = minimum === maximum ? minimum - 1 : minimum;
  const high = minimum === maximum ? maximum + 1 : maximum;
  const x = scaleLinear().domain([0, values.length - 1]).range([2, width - 2]);
  const y = scaleLinear().domain([low, high]).range([height - 4, 4]);
  const path = line<number>()
    .x((_, index) => x(index))
    .y((value) => y(value))(values) ?? "";

  return (
    <svg
      className={`sparkline sparkline--${tone}`}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
```

- [ ] **Step 4: Implement `BarSeries`**

Create `plus/apps/web/src/components/display/BarSeries.tsx`:

```tsx
import { scaleLinear } from "d3-scale";

import type { ChartDatum } from "./types.js";

export interface BarSeriesProps {
  readonly data: readonly ChartDatum[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

const WIDTH = 320;
const ROW_HEIGHT = 28;
const LABEL_WIDTH = 96;
const VALUE_WIDTH = 48;

export function BarSeries({
  data,
  ariaLabel,
  valueFormat = String,
}: BarSeriesProps) {
  if (data.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无数据</p>;
  }

  const values = data.map((datum) => datum.value);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const plotWidth = WIDTH - LABEL_WIDTH - VALUE_WIDTH;
  const x = scaleLinear()
    .domain([minimum, maximum === minimum ? minimum + 1 : maximum])
    .range([LABEL_WIDTH, LABEL_WIDTH + plotWidth]);
  const zero = x(0);

  return (
    <svg
      className="bar-series"
      viewBox={`0 0 ${WIDTH} ${data.length * ROW_HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
    >
      {data.map((datum, index) => {
        const top = index * ROW_HEIGHT;
        const valueX = x(datum.value);
        const left = Math.min(zero, valueX);
        const barWidth = Math.abs(valueX - zero);
        return (
          <g key={datum.key}>
            <text className="bar-series__label" x={0} y={top + 18}>{datum.label}</text>
            <rect
              className={`bar-series__fill--${datum.tone ?? "accent"}`}
              x={left}
              y={top + 6}
              width={barWidth}
              height={16}
              rx={3}
            />
            <text className="bar-series__value" x={WIDTH} y={top + 18} textAnchor="end">
              {valueFormat(datum.value)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
```

- [ ] **Step 5: Run the tests and verify they pass**

Run:

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Sparkline BarSeries
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add plus/apps/web/src/components/display/Sparkline.tsx plus/apps/web/src/components/display/BarSeries.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add sparkline and bar series primitives"
```

---

### Task 3: `StackedBar`, `DonutGauge`, and `Heatmap`

**Files:**
- Create: `plus/apps/web/src/components/display/StackedBar.tsx`
- Create: `plus/apps/web/src/components/display/DonutGauge.tsx`
- Create: `plus/apps/web/src/components/display/Heatmap.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append:

```tsx
import { DonutGauge } from "./DonutGauge.js";
import { Heatmap } from "./Heatmap.js";
import { StackedBar } from "./StackedBar.js";

describe("StackedBar", () => {
  it("renders a labelled segment per datum", () => {
    render(
      <StackedBar
        ariaLabel="材料状态构成"
        segments={[
          { key: "approved", label: "已通过", value: 3, tone: "success" },
          { key: "missing", label: "缺失", value: 1, tone: "danger" },
        ]}
      />,
    );

    expect(screen.getByRole("img", { name: "材料状态构成" })).toBeInTheDocument();
    expect(screen.getByText("已通过 3")).toBeInTheDocument();
    expect(screen.getByText("缺失 1")).toBeInTheDocument();
  });

  it("renders an empty state when the total is zero", () => {
    render(<StackedBar ariaLabel="材料状态构成" segments={[]} />);
    expect(screen.getByText("暂无数据")).toBeInTheDocument();
  });
});

describe("DonutGauge", () => {
  it("renders the percentage and an accessible label", () => {
    render(<DonutGauge value={3} max={4} label="准备度" />);
    expect(screen.getByRole("img", { name: "准备度 75%" })).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  it("clamps out-of-range values", () => {
    render(<DonutGauge value={9} max={4} label="准备度" />);
    expect(screen.getByText("100%")).toBeInTheDocument();
  });
});

describe("Heatmap", () => {
  it("renders row and column headers with cell labels", () => {
    render(
      <Heatmap
        ariaLabel="风险矩阵"
        rows={["春季现场"]}
        columns={["warning", "danger"]}
        cells={[
          { row: "春季现场", column: "warning", value: 2, tone: "warning" },
          { row: "春季现场", column: "danger", value: 0, tone: "neutral" },
        ]}
      />,
    );

    expect(screen.getByRole("table", { name: "风险矩阵" })).toBeInTheDocument();
    expect(screen.getByText("春季现场")).toBeInTheDocument();
    expect(screen.getByText("warning")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "春季现场 warning 2" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- StackedBar DonutGauge Heatmap
```

Expected: FAIL for missing modules.

- [ ] **Step 3: Implement `StackedBar`**

Create `plus/apps/web/src/components/display/StackedBar.tsx`:

```tsx
import type { ChartDatum } from "./types.js";

export interface StackedBarProps {
  readonly segments: readonly ChartDatum[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

export function StackedBar({
  segments,
  ariaLabel,
  valueFormat = String,
}: StackedBarProps) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  if (total <= 0) {
    return <p className="chart-frame__empty" role="status">暂无数据</p>;
  }

  return (
    <div>
      <div className="stacked-bar" role="img" aria-label={ariaLabel}>
        {segments.map((segment) => (
          <span
            key={segment.key}
            className={`stacked-bar__segment stacked-bar__segment--${segment.tone ?? "accent"}`}
            style={{ width: `${(Math.max(0, segment.value) / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="sr-only">
        {segments.map((segment) => (
          <li key={segment.key}>{segment.label} {valueFormat(segment.value)}</li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 4: Implement `DonutGauge`**

Create `plus/apps/web/src/components/display/DonutGauge.tsx`:

```tsx
import { arc as d3Arc } from "d3-shape";

export interface DonutGaugeProps {
  readonly value: number;
  readonly max?: number;
  readonly label: string;
  readonly size?: number;
  readonly valueFormat?: (ratio: number) => string;
}

export function DonutGauge({
  value,
  max = 100,
  label,
  size = 120,
  valueFormat = (ratio) => `${Math.round(ratio * 100)}%`,
}: DonutGaugeProps) {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const radius = size / 2;
  const thickness = Math.max(8, size * 0.1);
  const shape = d3Arc<{ startAngle: number; endAngle: number }>()
    .innerRadius(radius - thickness)
    .outerRadius(radius)
    .cornerRadius(6);
  const progress = shape({ startAngle: 0, endAngle: ratio * Math.PI * 2 }) ?? "";
  const formatted = valueFormat(ratio);

  return (
    <div className="donut-gauge" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={`${label} ${formatted}`}
      >
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={thickness}
        />
        <path d={progress} fill="var(--chart-1)" />
      </svg>
      <span className="donut-gauge__value">{formatted}</span>
    </div>
  );
}
```

- [ ] **Step 5: Implement `Heatmap`**

Create `plus/apps/web/src/components/display/Heatmap.tsx`:

```tsx
import type { HeatmapCell } from "./types.js";

export interface HeatmapProps {
  readonly rows: readonly string[];
  readonly columns: readonly string[];
  readonly cells: readonly HeatmapCell[];
  readonly ariaLabel: string;
}

export function Heatmap({ rows, columns, cells, ariaLabel }: HeatmapProps) {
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
              const value = cell?.value ?? 0;
              return (
                <td
                  key={column}
                  className={`heatmap__cell--${cell?.tone ?? "neutral"}`}
                  aria-label={`${row} ${column} ${value}`}
                >
                  {value}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

- [ ] **Step 6: Run the tests and verify they pass**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- StackedBar DonutGauge Heatmap
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add plus/apps/web/src/components/display/StackedBar.tsx plus/apps/web/src/components/display/DonutGauge.tsx plus/apps/web/src/components/display/Heatmap.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add stacked bar, donut gauge and heatmap"
```

---

### Task 4: `Timeline`, `RankBars`, and `Podium`

**Files:**
- Create: `plus/apps/web/src/components/display/Timeline.tsx`
- Create: `plus/apps/web/src/components/display/RankBars.tsx`
- Create: `plus/apps/web/src/components/display/Podium.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append:

```tsx
import { Podium } from "./Podium.js";
import { RankBars } from "./RankBars.js";
import { Timeline } from "./Timeline.js";

describe("Timeline", () => {
  it("marks the current item", () => {
    render(
      <Timeline
        ariaLabel="节目流程"
        currentKey="second"
        items={[
          { key: "first", label: "开场", meta: "18:30" },
          { key: "second", label: "合唱", meta: "18:45" },
        ]}
      />,
    );

    expect(screen.getByRole("list", { name: "节目流程" })).toBeInTheDocument();
    expect(screen.getByText("合唱").closest("li")).toHaveAttribute("aria-current", "step");
  });
});

describe("RankBars", () => {
  it("preserves the server-provided order", () => {
    render(
      <RankBars
        ariaLabel="当前排名"
        items={[
          { key: "a", rank: 1, label: "甲", value: 98 },
          { key: "b", rank: 2, label: "乙", value: 90 },
        ]}
      />,
    );

    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("甲");
    expect(rows[1]).toHaveTextContent("乙");
  });
});

describe("Podium", () => {
  it("renders the podium entries without reordering labels", () => {
    render(
      <Podium
        ariaLabel="前三名"
        entries={[
          { key: "a", rank: 1, label: "甲" },
          { key: "b", rank: 2, label: "乙" },
          { key: "c", rank: 3, label: "丙" },
        ]}
      />,
    );

    expect(screen.getByRole("list", { name: "前三名" })).toBeInTheDocument();
    expect(screen.getByText("甲")).toBeInTheDocument();
    expect(screen.getByText("乙")).toBeInTheDocument();
    expect(screen.getByText("丙")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Timeline RankBars Podium
```

Expected: FAIL for missing modules.

- [ ] **Step 3: Implement `Timeline`**

Create `plus/apps/web/src/components/display/Timeline.tsx`:

```tsx
import type { TimelineItem } from "./types.js";

export interface TimelineProps {
  readonly items: readonly TimelineItem[];
  readonly ariaLabel: string;
  readonly currentKey?: string;
}

export function Timeline({ items, ariaLabel, currentKey }: TimelineProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无流程</p>;
  }

  return (
    <ol className="timeline" aria-label={ariaLabel}>
      {items.map((item) => (
        <li
          key={item.key}
          className="timeline__item"
          aria-current={item.key === currentKey ? "step" : undefined}
        >
          <span>
            <span className="timeline__label">{item.label}</span>
            {item.meta === undefined ? null : (
              <span className="timeline__meta"> · {item.meta}</span>
            )}
            {item.detail === undefined ? null : (
              <p className="timeline__meta">{item.detail}</p>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
```

- [ ] **Step 4: Implement `RankBars`**

Create `plus/apps/web/src/components/display/RankBars.tsx`:

```tsx
import type { RankItem } from "./types.js";

export interface RankBarsProps {
  readonly items: readonly RankItem[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

/** Input order is the server's confirmed order; never re-sort here. */
export function RankBars({
  items,
  ariaLabel,
  valueFormat = String,
}: RankBarsProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无排名</p>;
  }

  const maximum = Math.max(1, ...items.map((item) => item.value));

  return (
    <ol className="rank-bars" aria-label={ariaLabel}>
      {items.map((item) => (
        <li className="rank-bars__row" key={item.key}>
          <span>{item.rank}</span>
          <span className="rank-bars__track">
            <span
              className="rank-bars__fill"
              style={{ display: "block", width: `${(item.value / maximum) * 100}%` }}
            />
          </span>
          <span>
            <span>{item.label}</span>
            <span className="rank-bars__value"> {valueFormat(item.value)}</span>
            {item.detail === undefined ? null : (
              <small className="timeline__meta"> {item.detail}</small>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
```

- [ ] **Step 5: Implement `Podium`**

Create `plus/apps/web/src/components/display/Podium.tsx`:

```tsx
import type { PodiumEntry } from "./types.js";

export interface PodiumProps {
  readonly entries: readonly PodiumEntry[];
  readonly ariaLabel: string;
  readonly valueFormat?: (value: number) => string;
}

/** Input order and ranks come from the server's confirmed snapshot; never compute them here. */
export function Podium({
  entries,
  ariaLabel,
  valueFormat = String,
}: PodiumProps) {
  if (entries.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无获奖信息</p>;
  }

  return (
    <ol className="podium" aria-label={ariaLabel}>
      {entries.map((entry) => (
        <li className="podium__entry" key={entry.key} data-rank={entry.rank}>
          <span className="podium__rank">第 {entry.rank} 名</span>
          <strong>{entry.label}</strong>
          {entry.value === undefined ? null : (
            <span className="rank-bars__value">{valueFormat(entry.value)}</span>
          )}
          {entry.detail === undefined ? null : (
            <span className="timeline__meta">{entry.detail}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
```

- [ ] **Step 6: Run the tests and verify they pass**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Timeline RankBars Podium
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add plus/apps/web/src/components/display/Timeline.tsx plus/apps/web/src/components/display/RankBars.tsx plus/apps/web/src/components/display/Podium.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add timeline, rank bars and podium"
```

---

### Task 5: `StatStrip`, `DataLegend`, `SectionHeader`, and `CountdownRing`

**Files:**
- Create: `plus/apps/web/src/components/display/StatStrip.tsx`
- Create: `plus/apps/web/src/components/display/DataLegend.tsx`
- Create: `plus/apps/web/src/components/display/SectionHeader.tsx`
- Create: `plus/apps/web/src/components/display/CountdownRing.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append:

```tsx
import { CountdownRing } from "./CountdownRing.js";
import { DataLegend } from "./DataLegend.js";
import { SectionHeader } from "./SectionHeader.js";
import { StatStrip } from "./StatStrip.js";

describe("StatStrip", () => {
  it("renders label, value and detail", () => {
    render(
      <StatStrip
        items={[
          { key: "programs", label: "节目", value: "12", detail: "已发布" },
          { key: "results", label: "赛果", value: "3" },
        ]}
      />,
    );

    expect(screen.getByText("节目")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("已发布")).toBeInTheDocument();
  });
});

describe("DataLegend", () => {
  it("renders labelled swatches", () => {
    render(
      <DataLegend
        items={[
          { key: "approved", label: "已通过", tone: "success" },
          { key: "missing", label: "缺失", tone: "danger" },
        ]}
      />,
    );

    expect(screen.getByText("已通过")).toBeInTheDocument();
    expect(screen.getByText("缺失")).toBeInTheDocument();
  });
});

describe("SectionHeader", () => {
  it("renders a heading and actions", () => {
    render(
      <SectionHeader title="节目单" description="按时间排序">
        <button type="button">打印</button>
      </SectionHeader>,
    );

    expect(screen.getByRole("heading", { name: "节目单" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打印" })).toBeInTheDocument();
  });
});

describe("CountdownRing", () => {
  it("formats the remaining time from the injected clock", () => {
    render(
      <CountdownRing
        target="2026-12-03T10:01:00Z"
        label="距开始"
        now={() => Date.parse("2026-12-03T10:00:30Z")}
      />,
    );

    expect(screen.getByRole("timer", { name: "距开始" })).toBeInTheDocument();
    expect(screen.getByText("00:30")).toBeInTheDocument();
  });

  it("shows the started state when the target has passed", () => {
    render(
      <CountdownRing
        target="2026-12-03T10:00:00Z"
        label="距开始"
        now={() => Date.parse("2026-12-03T10:00:30Z")}
      />,
    );

    expect(screen.getByText("已开始")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- StatStrip DataLegend SectionHeader CountdownRing
```

Expected: FAIL for missing modules.

- [ ] **Step 3: Implement `StatStrip`**

Create `plus/apps/web/src/components/display/StatStrip.tsx`:

```tsx
import type { StatItem } from "./types.js";

export interface StatStripProps {
  readonly items: readonly StatItem[];
}

export function StatStrip({ items }: StatStripProps) {
  if (items.length === 0) {
    return <p className="chart-frame__empty" role="status">暂无统计</p>;
  }

  return (
    <dl className="stat-strip">
      {items.map((item) => (
        <div className="stat-strip__item" key={item.key}>
          <dt className="stat-strip__label">{item.label}</dt>
          <dd className="stat-strip__value">{item.value}</dd>
          {item.detail === undefined ? null : (
            <dd className="stat-strip__detail">{item.detail}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}
```

- [ ] **Step 4: Implement `DataLegend`**

Create `plus/apps/web/src/components/display/DataLegend.tsx`:

```tsx
import type { LegendItem } from "./types.js";

export interface DataLegendProps {
  readonly items: readonly LegendItem[];
}

export function DataLegend({ items }: DataLegendProps) {
  return (
    <ul className="data-legend">
      {items.map((item) => (
        <li className="data-legend__item" key={item.key}>
          <span className={`data-legend__swatch data-legend__swatch--${item.tone}`} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 5: Implement `SectionHeader`**

Create `plus/apps/web/src/components/display/SectionHeader.tsx`:

```tsx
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
```

- [ ] **Step 6: Implement `CountdownRing`**

Create `plus/apps/web/src/components/display/CountdownRing.tsx`:

```tsx
import { useEffect, useRef, useState } from "react";

export interface CountdownRingProps {
  readonly target: string;
  readonly label: string;
  readonly size?: number;
  readonly now?: () => number;
}

function formatRemaining(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Presentational countdown. It never gates registration, voting, or publication;
 * the client clock may drift from the server.
 */
export function CountdownRing({
  target,
  label,
  size = 120,
  now = Date.now,
}: CountdownRingProps) {
  const targetTime = Date.parse(target);
  const [current, setCurrent] = useState(() => now());
  const nowRef = useRef(now);

  useEffect(() => {
    nowRef.current = now;
  }, [now]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") setCurrent(nowRef.current());
    }, 1000);
    const onVisible = (): void => setCurrent(nowRef.current());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const remaining = Number.isFinite(targetTime) ? targetTime - current : 0;
  const started = remaining <= 0;
  const ratio = started ? 1 : Math.max(0, Math.min(1, 1 - remaining / 3_600_000));
  const radius = size / 2;
  const thickness = Math.max(8, size * 0.1);
  const circumference = 2 * Math.PI * (radius - thickness / 2);

  return (
    <div className="countdown-ring" style={{ width: size, height: size }} role="timer" aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={thickness}
        />
        <circle
          cx={radius}
          cy={radius}
          r={radius - thickness / 2}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          transform={`rotate(-90 ${radius} ${radius})`}
        />
      </svg>
      <span className="countdown-ring__label">
        <span className="countdown-ring__value">
          {started ? "已开始" : formatRemaining(remaining)}
        </span>
        <span className="countdown-ring__caption">{label}</span>
      </span>
    </div>
  );
}
```

- [ ] **Step 7: Run the tests and verify they pass**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- StatStrip DataLegend SectionHeader CountdownRing
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add plus/apps/web/src/components/display/StatStrip.tsx plus/apps/web/src/components/display/DataLegend.tsx plus/apps/web/src/components/display/SectionHeader.tsx plus/apps/web/src/components/display/CountdownRing.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add stat strip, legend, section header and countdown"
```

---

### Task 6: `PosterImage`, `MediaPanel`, `DocumentCard`, and `EditorialHero`

**Files:**
- Create: `plus/apps/web/src/components/display/PosterImage.tsx`
- Create: `plus/apps/web/src/components/display/MediaPanel.tsx`
- Create: `plus/apps/web/src/components/display/DocumentCard.tsx`
- Create: `plus/apps/web/src/components/display/EditorialHero.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

First change the top import of `display.test.tsx` to:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
```

Then append:

```tsx
import { DocumentCard } from "./DocumentCard.js";
import { EditorialHero } from "./EditorialHero.js";
import { MediaPanel } from "./MediaPanel.js";
import { PosterImage } from "./PosterImage.js";

describe("PosterImage", () => {
  it("renders the image with alt text", () => {
    render(<PosterImage src="/cover.jpg" alt="活动封面" />);
    expect(screen.getByRole("img", { name: "活动封面" })).toHaveAttribute("src", "/cover.jpg");
  });

  it("falls back when the image fails", () => {
    render(<PosterImage src="/cover.jpg" alt="活动封面" fallback="春" />);
    fireEvent.error(screen.getByRole("img", { name: "活动封面" }));
    expect(screen.getByText("春")).toBeInTheDocument();
  });
});

describe("MediaPanel", () => {
  it("renders a video with controls", () => {
    render(<MediaPanel kind="video" src="/clip.mp4" title="节目视频" />);
    expect(screen.getByTitle("节目视频")).toHaveAttribute("controls");
  });
});

describe("DocumentCard", () => {
  it("renders a download link", () => {
    render(<DocumentCard name="报名表.pdf" href="/api/doc" byteLength={2048} />);
    expect(screen.getByRole("link", { name: /报名表\.pdf/ })).toHaveAttribute("href", "/api/doc");
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
  });
});

describe("EditorialHero", () => {
  it("renders the title, description and actions", () => {
    render(
      <EditorialHero
        eyebrow="ARTFLOW"
        title="春季现场"
        description="校园歌手大赛"
        imageUrl="/cover.jpg"
        actions={<a href="/join/spring">报名</a>}
      />,
    );

    expect(screen.getByRole("heading", { name: "春季现场" })).toBeInTheDocument();
    expect(screen.getByText("校园歌手大赛")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "报名" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- PosterImage MediaPanel DocumentCard EditorialHero
```

Expected: FAIL for missing modules.

- [ ] **Step 3: Implement `PosterImage`**

Create `plus/apps/web/src/components/display/PosterImage.tsx`:

```tsx
import { useState } from "react";

export interface PosterImageProps {
  readonly src?: string;
  readonly alt: string;
  readonly fallback?: string;
  readonly aspectRatio?: string;
}

export function PosterImage({
  src,
  alt,
  fallback,
  aspectRatio = "16 / 9",
}: PosterImageProps) {
  const [failed, setFailed] = useState(false);
  const showFallback = src === undefined || src === "" || failed;

  return (
    <div className="poster-image" style={{ aspectRatio }}>
      {showFallback ? (
        <div className="poster-image__fallback" role="img" aria-label={alt}>
          {fallback ?? alt.slice(0, 1)}
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 4: Implement `MediaPanel`**

Create `plus/apps/web/src/components/display/MediaPanel.tsx`:

```tsx
import { PosterImage } from "./PosterImage.js";

export interface MediaPanelProps {
  readonly kind: "image" | "audio" | "video";
  readonly src: string;
  readonly title: string;
  readonly poster?: string;
}

export function MediaPanel({ kind, src, title, poster }: MediaPanelProps) {
  if (kind === "image") {
    return <PosterImage src={src} alt={title} />;
  }

  return (
    <div className="media-panel">
      {kind === "audio" ? (
        <audio src={src} controls preload="metadata" title={title} aria-label={title} />
      ) : (
        <video
          src={src}
          controls
          preload="metadata"
          title={title}
          aria-label={title}
          poster={poster}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 5: Implement `DocumentCard`**

Create `plus/apps/web/src/components/display/DocumentCard.tsx`:

```tsx
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DocumentCardProps {
  readonly name: string;
  readonly href: string;
  readonly byteLength: number;
}

export function DocumentCard({ name, href, byteLength }: DocumentCardProps) {
  return (
    <div className="document-card">
      <span>{name}</span>
      <span>
        <small>{formatBytes(byteLength)}</small>
        {" · "}
        <a href={href} target="_blank" rel="noreferrer">打开或下载 {name}</a>
      </span>
    </div>
  );
}
```

- [ ] **Step 6: Implement `EditorialHero`**

Create `plus/apps/web/src/components/display/EditorialHero.tsx`:

```tsx
import type { ReactNode } from "react";

import { PosterImage } from "./PosterImage.js";

export interface EditorialHeroProps {
  readonly eyebrow?: string;
  readonly title: string;
  readonly description?: string;
  readonly imageUrl?: string;
  readonly actions?: ReactNode;
  readonly meta?: ReactNode;
}

export function EditorialHero({
  eyebrow,
  title,
  description,
  imageUrl,
  actions,
  meta,
}: EditorialHeroProps) {
  return (
    <header className="editorial-hero">
      <PosterImage src={imageUrl} alt={title} fallback={title.slice(0, 1)} aspectRatio="21 / 9" />
      <div className="editorial-hero__body">
        {eyebrow === undefined ? null : <p className="editorial-hero__eyebrow">{eyebrow}</p>}
        <h1 className="editorial-hero__title">{title}</h1>
        {description === undefined ? null : (
          <p className="editorial-hero__description">{description}</p>
        )}
        {meta === undefined ? null : <div>{meta}</div>}
        {actions === undefined ? null : <div className="editorial-hero__actions">{actions}</div>}
      </div>
    </header>
  );
}
```

- [ ] **Step 7: Run the tests and verify they pass**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- PosterImage MediaPanel DocumentCard EditorialHero
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add plus/apps/web/src/components/display/PosterImage.tsx plus/apps/web/src/components/display/MediaPanel.tsx plus/apps/web/src/components/display/DocumentCard.tsx plus/apps/web/src/components/display/EditorialHero.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add media and editorial primitives"
```

---

### Task 7: `Reveal`, `Stagger`, `CountUp`, and `StatusPulse`

**Files:**
- Create: `plus/apps/web/src/components/display/Reveal.tsx`
- Create: `plus/apps/web/src/components/display/Stagger.tsx`
- Create: `plus/apps/web/src/components/display/CountUp.tsx`
- Create: `plus/apps/web/src/components/display/StatusPulse.tsx`
- Modify: `plus/apps/web/src/components/display/display.test.tsx`

- [ ] **Step 1: Write the failing tests**

Append:

```tsx
import { StatusPulse } from "./StatusPulse.js";
import { CountUp } from "./CountUp.js";
import { Reveal } from "./Reveal.js";
import { Stagger } from "./Stagger.js";

describe("Reveal", () => {
  it("renders children when IntersectionObserver is unavailable", () => {
    render(<Reveal><p>内容</p></Reveal>);
    expect(screen.getByText("内容")).toBeInTheDocument();
  });

  it("reveals immediately when reduced motion is on", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({
        matches: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      render(<Reveal><p>立即</p></Reveal>);
      expect(screen.getByText("立即").parentElement).toHaveClass("reveal--visible");
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
    }
  });
});

describe("Stagger", () => {
  it("renders each child with an index", () => {
    render(
      <Stagger>
        <p>一</p>
        <p>二</p>
      </Stagger>,
    );

    expect(screen.getByText("一").parentElement?.style.getPropertyValue("--stagger-index")).toBe("0");
    expect(screen.getByText("二").parentElement?.style.getPropertyValue("--stagger-index")).toBe("1");
  });
});

describe("CountUp", () => {
  it("shows the final value immediately when reduced motion is on", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    try {
      render(<CountUp value={42} />);
      expect(screen.getByText("42")).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
    }
  });
});

describe("StatusPulse", () => {
  it("renders the label with a tone class", () => {
    render(<StatusPulse tone="warning" label="进行中" />);
    const pulse = screen.getByText("进行中");
    expect(pulse).toHaveClass("status-pulse--warning");
  });
});
```

- [ ] **Step 2: Run the tests and verify they fail**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Reveal Stagger CountUp StatusPulse
```

Expected: FAIL for missing modules.

- [ ] **Step 3: Implement `Reveal`**

Create `plus/apps/web/src/components/display/Reveal.tsx`:

```tsx
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export interface RevealProps {
  readonly children: ReactNode;
  readonly once?: boolean;
}

export function Reveal({ children, once = true }: RevealProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(() => reduced || typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (reduced || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const node = ref.current;
    if (node === null) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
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
    const fallback = window.setTimeout(() => setVisible(true), 1500);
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
```

- [ ] **Step 4: Implement `Stagger`**

Create `plus/apps/web/src/components/display/Stagger.tsx`:

```tsx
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
```

- [ ] **Step 5: Implement `CountUp`**

Create `plus/apps/web/src/components/display/CountUp.tsx`:

```tsx
import { useEffect, useState } from "react";

import { useReducedMotion } from "../../hooks/useReducedMotion.js";

export interface CountUpProps {
  readonly value: number;
  readonly durationMs?: number;
  readonly format?: (value: number) => string;
}

export function CountUp({
  value,
  durationMs = 420,
  format = (current) => String(Math.round(current)),
}: CountUpProps) {
  const reduced = useReducedMotion();
  const [current, setCurrent] = useState(reduced ? value : 0);

  useEffect(() => {
    if (reduced) {
      setCurrent(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - start) / durationMs);
      setCurrent(value * progress);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [durationMs, reduced, value]);

  return <span>{format(current)}</span>;
}
```

- [ ] **Step 6: Implement `StatusPulse`**

Create `plus/apps/web/src/components/display/StatusPulse.tsx`:

```tsx
import type { Tone } from "./types.js";

export interface StatusPulseProps {
  readonly label: string;
  readonly tone?: Exclude<Tone, "accent" | "info">;
}

export function StatusPulse({ label, tone = "success" }: StatusPulseProps) {
  return <span className={`status-pulse status-pulse--${tone}`}>{label}</span>;
}
```

- [ ] **Step 7: Run the tests and verify they pass**

```powershell
pnpm -C plus --filter @artflow-plus/web test -- Reveal Stagger CountUp StatusPulse
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add plus/apps/web/src/components/display/Reveal.tsx plus/apps/web/src/components/display/Stagger.tsx plus/apps/web/src/components/display/CountUp.tsx plus/apps/web/src/components/display/StatusPulse.tsx plus/apps/web/src/components/display/display.test.tsx
git commit -m "feat(web): add motion and status primitives"
```

---

### Task 8: Exports, full verification, and documentation

**Files:**
- Create: `plus/apps/web/src/components/display/index.ts`
- Modify: `plus/apps/web/package.json` (only if Task 1 dependency install has not already updated it)
- Modify: `docs/artflow-plus/specs/2026-12-03-frontend-display-richness-design.md` (mark M1 primitives as implemented)

- [ ] **Step 1: Create the barrel export**

Create `plus/apps/web/src/components/display/index.ts`:

```ts
export { BarSeries } from "./BarSeries.js";
export { ChartFrame } from "./ChartFrame.js";
export { CountUp } from "./CountUp.js";
export { CountdownRing } from "./CountdownRing.js";
export { DataLegend } from "./DataLegend.js";
export { DocumentCard } from "./DocumentCard.js";
export { DonutGauge } from "./DonutGauge.js";
export { EditorialHero } from "./EditorialHero.js";
export { Heatmap } from "./Heatmap.js";
export { MediaPanel } from "./MediaPanel.js";
export { Podium } from "./Podium.js";
export { PosterImage } from "./PosterImage.js";
export { RankBars } from "./RankBars.js";
export { Reveal } from "./Reveal.js";
export { SectionHeader } from "./SectionHeader.js";
export { Sparkline } from "./Sparkline.js";
export { StackedBar } from "./StackedBar.js";
export { Stagger } from "./Stagger.js";
export { StatStrip } from "./StatStrip.js";
export { StatusPulse } from "./StatusPulse.js";
export { Timeline } from "./Timeline.js";
export type {
  ChartDatum,
  HeatmapCell,
  LegendItem,
  PodiumEntry,
  RankItem,
  StatItem,
  TimelineItem,
  Tone,
} from "./types.js";
```

- [ ] **Step 2: Run the full web test suite**

```powershell
pnpm -C plus --filter @artflow-plus/web test
```

Expected: all existing tests plus the display tests pass. If a test fails, fix the implementation, not the assertion.

- [ ] **Step 3: Run the web type check**

```powershell
pnpm -C plus --filter @artflow-plus/web check
```

Expected: no TypeScript errors.

- [ ] **Step 4: Run the full workspace check and structural gates**

```powershell
pnpm -C plus run check
uv run pytest tests/gates -q
pwsh -NoProfile -File scripts/check_docs.ps1
```

Expected: all pass. If `check_docs` fails on the spec link, fix the link, not the checker.

- [ ] **Step 5: Mark M1 in the spec without rewriting the design**

In `docs/artflow-plus/specs/2026-12-03-frontend-display-richness-design.md`, append under section 12:

```markdown
> 实施状态：M1 展示基础层已完成（2026-12-03）；组件入口
> `plus/apps/web/src/components/display/index.ts`。
```

- [ ] **Step 6: Commit**

```powershell
git add plus/apps/web/src/components/display/index.ts plus/apps/web/package.json plus/pnpm-lock.yaml docs/artflow-plus/specs/2026-12-03-frontend-display-richness-design.md
git commit -m "feat(web): export the display primitive library"
```

---

## M1 Exit Criteria

- All 21 primitives import from `components/display/index.ts`.
- `pnpm -C plus --filter @artflow-plus/web test` passes.
- `pnpm -C plus run check` passes.
- `uv run pytest tests/gates -q` passes (70+ gates).
- `pwsh -NoProfile -File scripts/check_docs.ps1` passes.
- No file under `plus/apps/api`, `plus/packages`, or `plus/apps/worker` changed.
- No new network request or permission check exists inside `components/display/*`.

## Test architecture

- **Contracts / 契约**：M1 不改任何 contract；展示原语不导入 `@artflow-plus/contracts`。M2–M4 继续消费现有只读契约，不新增写契约。
- **Consumers / 消费者**：M1 的原语只被组件测试消费，不新增数据读取；M2–M4 的页面才是实际消费者。
- **Lifecycle / 生命周期**：纯展示组件，没有生命周期边、终态或 mode 写入；`CountdownRing` 明确只是展示，不门控任何命令。
- **Adapters / 适配器**：不新增 contract harness adapter；组件测试使用 Testing Library，不需要真实数据库或权限适配器。
- **Fault / 故障**：空数据、图片加载失败、observer 不触发、reduced motion、时钟偏差都有显式回退；每个原语的测试覆盖对应空态/失败态。
- **Anti-bloat / 反膨胀**：21 个原语一次实现，页面只组合；禁止 per-page 图表副本；不引入完整图表库。
- **Gates / 门禁**：`pnpm -C plus --filter @artflow-plus/web test`、`web check`、`pnpm -C plus run check`、`uv run pytest tests/gates -q`、`check_docs.ps1`；M1 不跑 `schema:check`，因为没有 schema 变更。

## Plan Self-Review (2026-12-03, two passes)

### Pass 1: component and test reliability

| Finding | Fix |
| --- | --- |
| `fireEvent` imported in Task 1 but unused until Task 6; strict `tsc` could fail | Task 6 explicitly changes the top import instead of adding a duplicate |
| `BarSeries` ignored negative values and would emit negative SVG widths | Diverging scale from a zero baseline; negative-value test added |
| `StackedBar` gave zero-value segments a 2px visible width | Removed `min-width` from segments |
| `PosterImage` fallback was `aria-hidden`, losing the alt text | Fallback now uses `role="img"` with the original alt |
| `MediaPanel` relied on `title` for the media accessible name | Added `aria-label={title}` to audio/video |
| `Reveal` could hide content forever if the observer never fired | 1500ms fallback reveal; reduced-motion test added |
| `CountdownRing` rebuilt its interval when an inline `now` prop changed | `nowRef` keeps the clock stable; interval runs once |
| `color-mix` had no fallback | Solid surface background before each `color-mix` declaration |
| `StatusPulse` animated without reduced-motion handling | Added pulse animation and disabled it under `prefers-reduced-motion` |
| `pnpm-lock.yaml` path and unused palette tokens | Corrected to `plus/pnpm-lock.yaml`; chart tokens live only in `themes.css` |

### Pass 2: backend authority and scope

| Check | Evidence |
| --- | --- |
| No API/runtime/contract/migration changes | File list and exit criteria only touch `plus/apps/web/**` and `plus/pnpm-lock.yaml` |
| Display components receive prepared data only | Architecture constraint: no `api/*`, no route params, no permission checks |
| No client-side authoritative ranking/tie/advancement | `RankBars` and `Podium` preserve server order; tests assert input order; code comments forbid re-sorting |
| No client-side vote/result computation | No display primitive consumes ballots or publishes results |
| Countdown is not authority | Component comment states it never gates registration, voting, or publication |
| No new public selector or endpoint | M1 has no data-fetching code; M2–M4 consume existing public responses |
| No schema or index changes | No backend files; `schema:check` is not in M1 gates |
| Dependency scope is frontend-only | Only `d3-scale` / `d3-shape` and their types are added to `@artflow-plus/web` |

### Post-review fixes (2026-12-03)

The independent M1 review reported ten findings. All were verified against the
implementation and fixed:

| Area | Fix |
| --- | --- |
| `DonutGauge` | The d3 arc path is now translated to the ring centre instead of rendering in the SVG corner. |
| Podium CSS | The primitive is namespaced as `.display-podium*`; it no longer collides with the results page's `.podium`. |
| `PosterImage` | A failed image resets when `src` changes, so a reused card can recover. |
| `Heatmap` | Missing cells render `—` with a "无数据" label; an empty matrix renders the empty state instead of a header-only table. |
| `Reveal` | The 1.5s fallback timer is cleared when the observer reports intersection. |
| `Sparkline` | Added explicit accent/neutral colour rules. |
| `Stagger` | Added the actual stagger-in animation; it is disabled under reduced motion. |
| `BarSeries` test | The negative-value test now asserts the zero baseline, x positions, and widths instead of a tautological width >= 0 check. |
| `CountUp` | Animates from the previous value rather than restarting at zero on every update. |
| `CountdownRing` | Invalid targets show "时间未确定" instead of "已开始"; the ring window is configurable through `windowMs`. |

Verification after the fixes: 135 test files / 477 tests, workspace check,
70 structural gates, and 298 documentation files.

## M2–M4 Plan Handoff

M2–M4 page plans are written at the start of each milestone, after M1's component APIs are real, so they can reference exact props and existing page markup instead of guessing. Each milestone gets its own plan file under `docs/artflow-plus/plans/` and its own branch, as required by the spec's milestone table.
