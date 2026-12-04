import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { ThemeProvider, useTheme } from "./ThemeProvider.js";

function Probe() {
  const { theme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button type="button" onClick={() => setTheme(theme === "graphite" ? "afterglow" : "graphite")}>
        toggle
      </button>
    </div>
  );
}

describe("ThemeProvider", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("falls back to the provided default", () => {
    render(
      <ThemeProvider defaultTheme="graphite">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("graphite");
  });

  it("persists a user choice", () => {
    render(
      <ThemeProvider defaultTheme="graphite">
        <Probe />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.getByTestId("theme")).toHaveTextContent("afterglow");
    expect(localStorage.getItem("artflow-theme")).toBe("afterglow");
  });

  it("ignores an invalid stored value", () => {
    localStorage.setItem("artflow-theme", "neon");
    render(
      <ThemeProvider defaultTheme="graphite">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("graphite");
  });

  it("maps the removed light theme to the dark default", () => {
    localStorage.setItem("artflow-theme", "paper");
    render(
      <ThemeProvider defaultTheme="graphite">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("graphite");
  });
});
