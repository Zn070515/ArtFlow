import { beforeEach, describe, expect, it, vi } from "vitest";

const apiFetchMock = vi.hoisted(() => vi.fn());
const fetchActivityAnalyticsMock = vi.hoisted(() => vi.fn());
const fetchLiveStateMock = vi.hoisted(() => vi.fn());
const fetchStudioStateMock = vi.hoisted(() => vi.fn());

vi.mock("./client.js", () => ({ apiFetch: apiFetchMock }));
vi.mock("./analytics.js", () => ({ fetchActivityAnalytics: fetchActivityAnalyticsMock }));
vi.mock("./live.js", () => ({ fetchLiveState: fetchLiveStateMock }));
vi.mock("./studio.js", () => ({ fetchStudioState: fetchStudioStateMock }));

import {
  fetchWorkspaceActivities,
  fetchWorkspaceAnalytics,
  fetchWorkspaceLiveState,
  fetchWorkspaceStudioState,
} from "./workspace.js";

describe("workspace API seam", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requests a bounded, filtered activity page from the shared endpoint", async () => {
    fetchActivityAnalyticsMock.mockResolvedValue({});
    fetchStudioStateMock.mockResolvedValue({});
    fetchLiveStateMock.mockResolvedValue({});
    apiFetchMock.mockResolvedValue({
      activities: [],
      total: 0,
      nextOffset: null,
      statusCounts: {},
    });

    await fetchWorkspaceActivities({
      limit: 12,
      offset: 24,
      search: "夏季",
      status: "active",
    });
    await fetchWorkspaceAnalytics("activity-1");
    await fetchWorkspaceStudioState("activity-1");
    await fetchWorkspaceLiveState("activity-1");

    expect(apiFetchMock).toHaveBeenCalledWith("/api/activities", {}, {
      limit: 12,
      offset: 24,
      search: "夏季",
      status: "active",
    });
    expect(fetchActivityAnalyticsMock).toHaveBeenCalledWith("activity-1");
    expect(fetchStudioStateMock).toHaveBeenCalledWith("activity-1");
    expect(fetchLiveStateMock).toHaveBeenCalledWith("activity-1");
  });
});
