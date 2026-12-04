import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BarSeries } from "./BarSeries.js";
import { ChartFrame } from "./ChartFrame.js";
import { CountUp } from "./CountUp.js";
import { CountdownRing } from "./CountdownRing.js";
import { DataLegend } from "./DataLegend.js";
import { DocumentCard } from "./DocumentCard.js";
import { DonutGauge } from "./DonutGauge.js";
import { EditorialHero } from "./EditorialHero.js";
import { Heatmap } from "./Heatmap.js";
import { MediaPanel } from "./MediaPanel.js";
import { Podium } from "./Podium.js";
import { PosterImage } from "./PosterImage.js";
import { RankBars } from "./RankBars.js";
import { Reveal } from "./Reveal.js";
import { SectionHeader } from "./SectionHeader.js";
import { Sparkline } from "./Sparkline.js";
import { StackedBar } from "./StackedBar.js";
import { Stagger } from "./Stagger.js";
import { StatStrip } from "./StatStrip.js";
import { StatusPulse } from "./StatusPulse.js";
import { Timeline } from "./Timeline.js";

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

  it("exposes the neutral tone class", () => {
    render(<Sparkline values={[1, 2]} label="中性趋势" tone="neutral" />);
    expect(screen.getByRole("img", { name: "中性趋势" })).toHaveClass("sparkline--neutral");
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

    const rects = container.querySelectorAll("rect");
    const negative = rects[0]!;
    const positive = rects[1]!;
    // Domain [-2, 4] mapped to [96, 272]: zero sits at 96 + 2/6 * 176.
    const zero = 96 + (2 / 6) * 176;
    expect(Number(negative.getAttribute("x"))).toBeCloseTo(96);
    expect(Number(negative.getAttribute("width"))).toBeCloseTo(zero - 96);
    expect(Number(positive.getAttribute("x"))).toBeCloseTo(zero);
    expect(Number(positive.getAttribute("width"))).toBeCloseTo(272 - zero);
  });
});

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
    const chart = screen.getByRole("img", { name: "准备度 75%" });
    expect(chart).toBeInTheDocument();
    const arc = chart.querySelector<SVGCircleElement>(".donut-gauge__arc");
    expect(arc).not.toBeNull();
    // radius 60, thickness 12 -> r 54; 75% leaves a quarter of the ring open.
    const circumference = 2 * Math.PI * 54;
    expect(Number(arc?.getAttribute("stroke-dasharray"))).toBeCloseTo(circumference, 1);
    expect(Number(arc?.style.strokeDashoffset)).toBeCloseTo(circumference * 0.25, 1);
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

  it("distinguishes a missing cell from a real zero", () => {
    render(
      <Heatmap
        ariaLabel="风险矩阵"
        rows={["春季现场"]}
        columns={["warning"]}
        cells={[]}
      />,
    );

    expect(screen.getByRole("cell", { name: "春季现场 warning 无数据" })).toHaveTextContent("—");
  });

  it("renders an empty state for an empty matrix", () => {
    render(<Heatmap ariaLabel="风险矩阵" rows={[]} columns={[]} cells={[]} />);
    expect(screen.getByText("暂无数据")).toBeInTheDocument();
  });
});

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

  it("counts numeric values on update only when animation is requested", async () => {
    const { rerender } = render(
      <StatStrip animate items={[{ key: "seats", label: "席位", value: "3" }]} />,
    );
    expect(screen.getByText("3")).toBeInTheDocument();

    rerender(<StatStrip animate items={[{ key: "seats", label: "席位", value: "9" }]} />);
    expect(screen.getByText("3")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("9")).toBeInTheDocument(), { timeout: 3000 });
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

  it("does not claim the event started when the target is invalid", () => {
    render(<CountdownRing target="not-a-date" label="距开始" />);
    expect(screen.getByText("时间未确定")).toBeInTheDocument();
    expect(screen.queryByText("已开始")).not.toBeInTheDocument();
  });

  it("formats multi-hour remainders compactly", () => {
    render(
      <CountdownRing
        target="2026-12-03T12:00:00Z"
        label="距开始"
        now={() => Date.parse("2026-12-03T10:00:00Z")}
      />,
    );
    expect(screen.getByText("2时00分")).toBeInTheDocument();
  });
});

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

  it("retries when the source changes after a failure", () => {
    const { rerender } = render(<PosterImage src="/broken.jpg" alt="活动封面" />);
    fireEvent.error(screen.getByRole("img", { name: "活动封面" }));
    rerender(<PosterImage src="/good.jpg" alt="活动封面" />);
    expect(screen.getByRole("img", { name: "活动封面" })).toHaveAttribute("src", "/good.jpg");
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
  it("renders the current value on first paint instead of zero", () => {
    render(<CountUp value={42} />);
    expect(screen.getByText("42")).toBeInTheDocument();
  });

  it("shows the final value immediately when reduced motion is on", () => {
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
