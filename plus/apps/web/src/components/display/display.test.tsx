import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BarSeries } from "./BarSeries.js";
import { ChartFrame } from "./ChartFrame.js";
import { Sparkline } from "./Sparkline.js";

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
