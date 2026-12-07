import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useQueryMock = vi.hoisted(() => vi.fn());
const useNavigateMock = vi.hoisted(() => vi.fn());
const useSessionMock = vi.hoisted(() => vi.fn());
const hasWorkspaceAccessMock = vi.hoisted(() => vi.fn());
const hasOpsAccessMock = vi.hoisted(() => vi.fn());
const hasStudioAccessMock = vi.hoisted(() => vi.fn());
const hasLiveAccessMock = vi.hoisted(() => vi.fn());
const canManageAccountsMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-query", () => ({ useQuery: useQueryMock }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: useNavigateMock }));
vi.mock("../../auth/SessionProvider.js", () => ({
  useSession: useSessionMock,
  hasWorkspaceAccess: hasWorkspaceAccessMock,
  hasOpsAccess: hasOpsAccessMock,
  hasStudioAccess: hasStudioAccessMock,
  hasLiveAccess: hasLiveAccessMock,
  canManageAccounts: canManageAccountsMock,
}));

import { CommandPalette } from "./CommandPalette.js";

describe("CommandPalette", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    useNavigateMock.mockReturnValue(navigateMock);
    useSessionMock.mockReturnValue({ session: { actor: { permissions: ["*"], roles: ["staff"] } } });
    hasWorkspaceAccessMock.mockReturnValue(true);
    hasOpsAccessMock.mockReturnValue(true);
    hasStudioAccessMock.mockReturnValue(true);
    hasLiveAccessMock.mockReturnValue(true);
    canManageAccountsMock.mockReturnValue(true);
    useQueryMock.mockReturnValue({ data: [], isFetching: false });
  });

  it("filters navigation commands and runs the selected one", async () => {
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} />);

    const input = screen.getByRole("combobox");
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.change(input, { target: { value: "运营" } });
    expect(screen.getByRole("option", { name: /打开运营控制台/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(input, { key: "Enter" });

    expect(navigateMock).toHaveBeenCalledWith({ to: "/ops" });
    expect(onClose).toHaveBeenCalled();
  });

  it("searches activities and opens the workspace detail", async () => {
    useQueryMock.mockReturnValue({
      data: [
        {
          id: "act-1",
          title: "春季现场",
          publicCode: "SPRING-1",
          status: "active",
          revision: 1,
          enabledCapabilities: [],
        },
      ],
      isFetching: false,
    });
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} />);

    await screen.findByText("春季现场");
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "春季" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(navigateMock).toHaveBeenCalledWith({
      to: "/workspace/$activityId",
      params: { activityId: "act-1" },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
