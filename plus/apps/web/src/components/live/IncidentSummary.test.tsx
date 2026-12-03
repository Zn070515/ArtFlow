import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useQueryMock = vi.hoisted(() => vi.fn());
const refetch = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-query", () => ({ useQuery: useQueryMock }));

import { IncidentSummary } from "./IncidentSummary.js";

beforeEach(() => {
  useQueryMock.mockReset();
  refetch.mockReset();
  useQueryMock.mockReturnValue({
    data: [
      { id: "i1", title: "话筒没有声音", status: "open" },
      { id: "i2", title: "灯光已恢复", status: "resolved" },
    ],
    error: null,
    refetch,
  });
});

describe("IncidentSummary", () => {
  it("polls and shows the unresolved pulse and titles", () => {
    render(<IncidentSummary activityId="act-1" mode="formal" />);

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ refetchInterval: 15_000 }),
    );
    expect(screen.getByText("1 项未解决")).toHaveClass("status-pulse--danger");
    expect(screen.getByText("话筒没有声音")).toBeInTheDocument();
    expect(screen.queryByText("灯光已恢复")).not.toBeInTheDocument();
  });

  it("does not query without incident read permission", () => {
    render(<IncidentSummary activityId="act-1" mode="formal" enabled={false} />);

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(screen.queryByTestId("live-incident-summary")).not.toBeInTheDocument();
  });

  it("shows an explicit error state instead of hiding", () => {
    useQueryMock.mockReturnValue({ data: undefined, error: new Error("offline"), refetch });
    render(<IncidentSummary activityId="act-1" mode="formal" />);

    expect(screen.getByText("事故状态未知")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalled();
  });
});
