import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const locationMock = vi.hoisted(() => vi.fn());
const useSessionMock = vi.hoisted(() => vi.fn());
const logoutMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: { readonly children: ReactNode; readonly to: string; readonly [key: string]: unknown }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useLocation: locationMock,
  useNavigate: () => vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: [], isFetching: false }),
}));

vi.mock("../../auth/SessionProvider.js", () => ({
  canManageAccounts: () => true,
  hasLiveAccess: () => true,
  hasOpsAccess: () => true,
  hasStudioAccess: () => true,
  hasWorkspaceAccess: () => true,
  useSession: useSessionMock,
}));

vi.mock("../hero/AuroraScene.js", () => ({
  AuroraScene: ({ reducedMotion }: { readonly reducedMotion: boolean }) => (
    <div aria-hidden="true" data-testid={reducedMotion ? "static-backdrop" : "aurora-scene"} />
  ),
}));

vi.mock("../../hooks/useReducedMotion.js", () => ({
  useReducedMotion: () => false,
}));

import { ConsoleShell } from "./ConsoleShell.js";
import { JudgeShell } from "./JudgeShell.js";
import { PortalShell } from "./PortalShell.js";

describe("PortalShell and ConsoleShell", () => {
  beforeEach(() => {
    locationMock.mockReturnValue({ pathname: "/ops/activity-1" });
    useSessionMock.mockReturnValue({
      session: {
        actor: { permissions: ["*"], roles: ["staff"] },
      },
      logout: logoutMock,
    });
  });

  it("opts Workspace into the Ambient OS backdrop", () => {
    locationMock.mockReturnValue({ pathname: "/workspace" });
    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    expect(document.querySelector('[data-ambient="workspace"]')).not.toBeNull();
    expect(document.querySelector(".ambient-backdrop")).not.toBeNull();
  });

  it.each([
    ["/studio/act-1", "studio"],
    ["/ops/act-1", "ops"],
    ["/live/act-1", "live"],
  ])("opts %s into the %s Ambient surface", (pathname, surface) => {
    locationMock.mockReturnValue({ pathname });
    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    expect(document.querySelector(`[data-ambient="${surface}"]`)).not.toBeNull();
    expect(document.querySelector(".ambient-backdrop")).not.toBeNull();
  });

  it("puts account, join and login pages on the base Ambient surface", () => {
    locationMock.mockReturnValue({ pathname: "/accounts" });
    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    expect(document.querySelector('[data-ambient="console"]')).not.toBeNull();
    expect(document.querySelector(".ambient-backdrop")).not.toBeNull();
  });

  it("renders Console navigation and marks the current section", () => {
    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    expect(document.querySelector('[data-shell="console"][data-theme="graphite"]')).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Console 主导航" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "运营" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "工作台" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "跳到主内容" })).toHaveAttribute("href", "#main");
    expect(document.querySelector("main")).toHaveAttribute("id", "main");
    expect(screen.getByText("page")).toBeInTheDocument();
  });

  it("keeps Portal branding and exposes the public navigation", () => {
    locationMock.mockReturnValue({ pathname: "/" });

    render(
      <PortalShell>
        <p>public page</p>
      </PortalShell>,
    );

    expect(document.querySelector('[data-shell="portal"][data-theme="afterglow"]')).not.toBeNull();
    expect(screen.getByLabelText("ArtFlow 首页")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "报名" })).toBeInTheDocument();
    expect(screen.getByTestId("static-backdrop")).toBeInTheDocument();
    expect(screen.getByText("public page")).toBeInTheDocument();
  });

  it("uses a static Portal background for Vote routes", () => {
    locationMock.mockReturnValue({ pathname: "/vote/session-1" });

    render(
      <PortalShell>
        <p>vote page</p>
      </PortalShell>,
    );

    expect(document.querySelector('[data-theme="afterglow"]')).not.toBeNull();
    expect(screen.getByTestId("static-backdrop")).toBeInTheDocument();
    expect(screen.queryByTestId("aurora-scene")).not.toBeInTheDocument();
  });

  it.each([
    ["/join", "报名 · 参与者"],
    ["/login", "登录"],
    ["/workspace/activity-1", "工作台 · 活动"],
  ])("labels %s as %s", (pathname, label) => {
    locationMock.mockReturnValue({ pathname });

    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    expect(screen.getByLabelText("当前工作区")).toHaveTextContent(label);
  });

  it("closes the mobile navigation with Escape and restores trigger focus", async () => {
    render(
      <ConsoleShell>
        <p>page</p>
      </ConsoleShell>,
    );

    const toggle = screen.getByRole("button", { name: "打开 Console 导航" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(document.activeElement).toBe(toggle));
  });

  it("marks the mobile drawer as a dialog and inerts the page", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes("max-width"),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    try {
      render(
        <ConsoleShell>
          <p>page</p>
        </ConsoleShell>,
      );
      fireEvent.click(screen.getByRole("button", { name: "打开 Console 导航" }));
      expect(screen.getByRole("dialog", { name: "Console 侧栏" })).toBeInTheDocument();
      expect(document.querySelector(".console-main")?.hasAttribute("inert")).toBe(true);
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
    }
  });
});
