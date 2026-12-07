import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useQueryMock = vi.hoisted(() => vi.fn());
const useSearchMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());
const useSessionMock = vi.hoisted(() => vi.fn());
const fetchWorkspaceActivitiesMock = vi.hoisted(() => vi.fn());
const hasWorkspaceAccessMock = vi.hoisted(() => vi.fn());
const hasOpsAccessMock = vi.hoisted(() => vi.fn());
const hasStudioAccessMock = vi.hoisted(() => vi.fn());
const hasLiveAccessMock = vi.hoisted(() => vi.fn());
const hasAnalyticsAccessMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-query", () => ({
  useQuery: useQueryMock,
  keepPreviousData: (value: unknown) => value,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, ...props }: { readonly children: ReactNode; readonly to: string; readonly params?: Record<string, string>; readonly [key: string]: unknown }) => {
    const href = Object.entries(params ?? {}).reduce(
      (value, [key, replacement]) => value.replace(`$${key}`, replacement),
      to,
    );
    return <a href={href} {...props}>{children}</a>;
  },
  useParams: () => ({ activityId: "activity-1" }),
  useSearch: useSearchMock,
  useNavigate: () => navigateMock,
}));
vi.mock("../api/workspace.js", () => ({ fetchWorkspaceActivities: fetchWorkspaceActivitiesMock }));
vi.mock("../auth/RequireSession.js", () => ({
  RequireSession: ({ children }: { readonly children: ReactNode }) => <>{children}</>,
}));
vi.mock("../auth/SessionProvider.js", () => ({
  hasStudioAccess: hasStudioAccessMock,
  hasOpsAccess: hasOpsAccessMock,
  hasLiveAccess: hasLiveAccessMock,
  hasAnalyticsAccess: hasAnalyticsAccessMock,
  hasWorkspaceAccess: hasWorkspaceAccessMock,
  useSession: useSessionMock,
}));
vi.mock("../components/console/ConsolePagination.js", () => ({
  ConsolePagination: () => <nav aria-label="分页" />,
}));

import { WorkspacePage } from "./workspace.js";

const activities = [
  {
    id: "activity-1",
    title: "春季现场",
    publicCode: "SPRING-1",
    status: "active",
    revision: 2,
    enabledCapabilities: ["registration"],
  },
  {
    id: "activity-2",
    title: "夏季决赛",
    publicCode: "SUMMER-2",
    status: "draft",
    revision: 1,
    enabledCapabilities: [],
  },
];

describe("WorkspacePage", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    useSearchMock.mockReturnValue({ q: "", status: "", page: 1 });
    useSessionMock.mockReturnValue({ session: { actor: { permissions: ["*"], roles: ["staff"] } } });
    hasWorkspaceAccessMock.mockReturnValue(true);
    hasOpsAccessMock.mockReturnValue(true);
    hasStudioAccessMock.mockReturnValue(true);
    hasLiveAccessMock.mockReturnValue(true);
    hasAnalyticsAccessMock.mockReturnValue(true);
    fetchWorkspaceActivitiesMock.mockResolvedValue({
      activities,
      total: activities.length,
      nextOffset: null,
      statusCounts: { active: 1, draft: 1 },
    });
    useQueryMock.mockImplementation((options: { readonly queryKey: readonly unknown[] }) => {
      const data = options.queryKey[0] === "workspace-activities"
        ? { activities, total: activities.length, nextOffset: null, statusCounts: { active: 1, draft: 1 } }
        : options.queryKey[0] === "workspace-risk"
          ? { activities: [] }
          : [];
      return { data, error: null, isPending: false, isFetching: false, refetch: vi.fn() };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the ambient summary strip", () => {
    render(<WorkspacePage />);

    expect(screen.getByText("待关注")).toBeInTheDocument();
    expect(screen.getByText("运行平稳")).toBeInTheDocument();
  });

  it("renders the server-provided activity page", () => {
    render(<WorkspacePage />);

    expect(screen.getByRole("heading", { name: "活动工作台" })).toBeInTheDocument();
    expect(screen.getByText("春季现场")).toBeInTheDocument();
    expect(screen.getByText("夏季决赛")).toBeInTheDocument();
    expect(screen.getByText(/共 2 个活动/)).toBeInTheDocument();
  });

  it("debounces the search before writing it to the URL", async () => {
    vi.useFakeTimers();
    render(<WorkspacePage />);

    fireEvent.change(screen.getByRole("searchbox", { name: "搜索活动" }), {
      target: { value: "夏季" },
    });
    expect(navigateMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(navigateMock).toHaveBeenCalledTimes(1);
    const options = navigateMock.mock.calls[0]?.[0] as {
      search: Record<string, unknown>;
      replace: boolean;
    };
    expect(options.replace).toBe(true);
    expect(options.search).toEqual({ q: "夏季" });
  });

  it("drives the query from the URL search state", () => {
    useSearchMock.mockReturnValue({ q: "夏季", status: "active", page: 1 });
    render(<WorkspacePage />);

    const call = useQueryMock.mock.calls
      .map((entry) => entry[0] as { readonly queryKey: readonly unknown[] })
      .find((options) => options.queryKey[0] === "workspace-activities");
    expect(call?.queryKey).toEqual(["workspace-activities", 1, "夏季", "active"]);
    expect(screen.getByRole("searchbox", { name: "搜索活动" })).toHaveValue("夏季");
  });

  it("does not request analytics without analytics permission", () => {
    hasAnalyticsAccessMock.mockReturnValue(false);
    render(<WorkspacePage />);

    const call = useQueryMock.mock.calls
      .map((entry) => entry[0] as { readonly queryKey: readonly unknown[]; readonly enabled: boolean })
      .find((options) => options.queryKey[0] === "workspace-analytics");
    expect(call?.enabled).toBe(false);
  });

  it("offers a new-activity link only when the empty workspace has Studio access", () => {
    useQueryMock.mockReturnValue({ data: [], error: null, isPending: false, refetch: vi.fn() });
    const view = render(<WorkspacePage />);

    expect(screen.getByText("还没有活动，先新建一个。")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "新建活动" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "新建活动" })[0]).toHaveAttribute("href", "/studio/new");

    hasStudioAccessMock.mockReturnValue(false);
    view.rerender(<WorkspacePage />);
    expect(screen.queryByRole("link", { name: "新建活动" })).not.toBeInTheDocument();
    expect(screen.getByText("当前账号还没有创建活动的权限。")).toBeInTheDocument();
  });

  it("shows a retry action when the activity list fails", () => {
    const refetch = vi.fn();
    useQueryMock.mockReturnValue({ data: undefined, error: new Error("offline"), isPending: false, refetch });
    render(<WorkspacePage />);

    expect(screen.getByRole("alert")).toHaveTextContent("活动列表暂时无法加载");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the analytics request disabled while the activity list is pending", () => {
    useQueryMock.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: vi.fn() });

    render(<WorkspacePage />);

    const call = useQueryMock.mock.calls
      .map((entry) => entry[0] as { readonly queryKey: readonly unknown[]; readonly enabled: boolean })
      .find((options) => options.queryKey[0] === "workspace-analytics");
    expect(call?.enabled).toBe(false);
  });

  it("explains that a participant-only account should use the join flow", () => {
    hasWorkspaceAccessMock.mockReturnValue(false);
    render(<WorkspacePage />);

    expect(screen.getByText("当前账号没有主办方工作台权限。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "进入报名" })).toHaveAttribute("href", "/join");
  });
});
