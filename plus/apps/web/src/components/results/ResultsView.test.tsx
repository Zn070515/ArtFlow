import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { PublicResults } from "../../api/public-results.js";
import { formatReleasedAt, ResultsView } from "./ResultsView.js";

const originalCss = globalThis.CSS;
afterEach(() => {
  Object.defineProperty(globalThis, "CSS", { configurable: true, value: originalCss });
});

const data: PublicResults = {
  activity: { publicCode: "ABC123" },
  activityTitle: "2026 院十佳",
  results: [
    {
      releaseId: "release-1",
      stageKey: "final_podium",
      publicTitle: "2026 院十佳 · 正式赛果",
      releasedAt: "2026-10-20T18:00:00.000Z",
      decisions: [
        { rank: 1, contestantId: "singer-a", contestantName: "林晓雨", score: "98.30" },
        { rank: 2, contestantId: "singer-b", contestantName: "陈一", score: "97.80" },
      ],
      awards: [{ award: "冠军", contestantId: "singer-a", contestantName: "林晓雨" }],
    },
  ],
};

describe("ResultsView", () => {
  it("renders the frozen public identity and ranking", () => {
    render(<ResultsView data={data} />);
    expect(screen.getByRole("heading", { name: "2026 院十佳" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2026 院十佳 · 正式赛果" })).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]!).getByText("林晓雨")).toBeInTheDocument();
    expect(within(rows[0]!).queryByText("singer-a")).toBeNull();
    expect(within(rows[1]!).getByText("97.80")).toBeInTheDocument();
    expect(screen.getByText("冠军")).toBeInTheDocument();
  });

  it("renders the official results summary", () => {
    render(<ResultsView data={data} />);

    const summary = screen.getByRole("region", { name: "赛果概览" });
    expect(within(summary).getByText("正式赛果")).toBeInTheDocument();
    expect(within(summary).getByText("赛段")).toBeInTheDocument();
    expect(within(summary).getByText("获奖名次")).toBeInTheDocument();
  });

  it("formats the release timestamp", () => {
    expect(formatReleasedAt("2026-10-20T18:00:00.000Z")).toContain("2026");
  });

  it("falls back to --sibling-index when sibling-index() is unsupported", () => {
    Object.defineProperty(globalThis, "CSS", { configurable: true, value: { supports: () => false } });
    const { container } = render(<ResultsView data={data} />);
    const rows = container.querySelectorAll<HTMLElement>(".rank-row");
    expect(rows[0]?.style.getPropertyValue("--sibling-index")).toBe("1");
    expect(rows[1]?.style.getPropertyValue("--sibling-index")).toBe("2");
  });

  it("does not write the fallback when sibling-index() is supported", () => {
    Object.defineProperty(globalThis, "CSS", { configurable: true, value: { supports: () => true } });
    const { container } = render(<ResultsView data={data} />);
    const rows = container.querySelectorAll<HTMLElement>(".rank-row");
    expect(rows[0]?.style.getPropertyValue("--sibling-index")).toBe("");
  });
});

it("renders a percent unit without the score suffix", () => {
  render(
    <ResultsView
      data={{
        activity: { publicCode: "VOTE-1" },
        activityTitle: "人气投票",
        results: [
          {
            releaseId: "release-1",
            stageKey: "vote_result",
            publicTitle: "人气投票 · 投票结果",
            releasedAt: "2026-10-27T10:00:00Z",
            decisions: [
              { rank: 1, contestantId: "candidate-a", contestantName: "候选甲", score: "66.67", unit: "percent" },
            ],
            awards: [],
          },
        ],
      }}
    />,
  );
  expect(screen.getByText("66.67%")).toBeInTheDocument();
  expect(screen.getByText(/第 1 名.*候选甲.*66\.67%/)).toBeInTheDocument();
});
