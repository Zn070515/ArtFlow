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
