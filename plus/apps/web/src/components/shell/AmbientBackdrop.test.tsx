import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/useReducedMotion.js", () => ({
  useReducedMotion: () => false,
}));

import { AmbientBackdrop } from "./AmbientBackdrop.js";

describe("AmbientBackdrop", () => {
  it("renders the decorative ambient layers", () => {
    const { container } = render(<AmbientBackdrop />);

    expect(container.querySelector(".ambient-backdrop")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(container.querySelectorAll(".ambient-orb")).toHaveLength(3);
    expect(container.querySelector(".ambient-spotlight")).not.toBeNull();
    expect(container.querySelector(".ambient-grain")).not.toBeNull();
  });
});
