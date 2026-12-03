import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useQueryMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-query", () => ({ useQuery: useQueryMock }));

import { CapabilityMap } from "./CapabilityMap.js";

beforeEach(() => {
  useQueryMock.mockReset();
  useQueryMock.mockReturnValue({
    data: {
      capabilities: [
        {
          identity: "registration",
          version: "1",
          dependencies: ["materials", "questionnaire"],
          conflicts: [],
          definitionSchemaVersion: 1,
          surfaces: ["studio"],
        },
        {
          identity: "grouping",
          version: "1",
          dependencies: ["registration", "competition"],
          conflicts: [],
          definitionSchemaVersion: 1,
          surfaces: ["studio"],
        },
      ],
    },
    error: null,
  });
});

describe("CapabilityMap", () => {
  it("shows satisfied and missing dependencies", () => {
    render(<CapabilityMap enabledCapabilities={["registration", "grouping"]} />);

    expect(screen.getByText("能力依赖")).toBeInTheDocument();
    expect(screen.getByText("报名")).toBeInTheDocument();
    expect(screen.getByText("材料 · 未启用")).toBeInTheDocument();
    expect(screen.getByText("报名 · 已启用")).toBeInTheDocument();
    expect(screen.getByText("比赛 · 未启用")).toBeInTheDocument();
  });

  it("degrades when the capability read fails", () => {
    useQueryMock.mockReturnValue({ data: undefined, error: new Error("offline") });
    render(<CapabilityMap enabledCapabilities={["registration"]} />);

    expect(screen.getByText("能力依赖暂时无法加载。")).toBeInTheDocument();
  });

  it("skips the request and shows the empty state when nothing is enabled", () => {
    render(<CapabilityMap enabledCapabilities={[]} />);

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(screen.getByText("还没有启用能力。")).toBeInTheDocument();
  });

  it("marks a capability that is no longer registered", () => {
    render(<CapabilityMap enabledCapabilities={["removed-capability"]} />);

    expect(screen.getByText("未注册")).toBeInTheDocument();
  });
});
