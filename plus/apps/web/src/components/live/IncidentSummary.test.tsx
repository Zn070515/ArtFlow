import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: [
      { id: "i1", title: "话筒没有声音", status: "open" },
      { id: "i2", title: "灯光已恢复", status: "resolved" },
    ],
    error: null,
  }),
}));

import { IncidentSummary } from "./IncidentSummary.js";

describe("IncidentSummary", () => {
  it("shows the unresolved pulse and titles", () => {
    render(<IncidentSummary activityId="act-1" mode="formal" />);

    expect(screen.getByText("1 项未解决")).toHaveClass("status-pulse--danger");
    expect(screen.getByText("话筒没有声音")).toBeInTheDocument();
    expect(screen.queryByText("灯光已恢复")).not.toBeInTheDocument();
  });
});
