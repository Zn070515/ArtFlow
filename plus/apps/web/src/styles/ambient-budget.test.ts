import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const stylesDirectory = join(process.cwd(), "src", "styles");

describe("ambient material budget", () => {
  it("keeps the blur layers bounded so low-end GPUs stay usable", async () => {
    const css = await readFile(join(stylesDirectory, "ambient.css"), "utf8");
    const blurLayers = css.match(/backdrop-filter:\s*blur/g) ?? [];
    // Every backdrop-filter creates a compositing layer over an animated
    // backdrop. Keep the count small and add a reason before raising it.
    expect(blurLayers.length).toBeLessThanOrEqual(10);
    expect(css.match(/will-change:/g) ?? []).toHaveLength(1);
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("implements the futuristic console details instead of leaving dead selectors", async () => {
    const css = await readFile(join(stylesDirectory, "ambient.css"), "utf8");
    expect(css).toContain("offset-path: inset(0 round var(--radius-4))");
    expect(css).toContain("@keyframes live-border-run");
    expect(css).not.toContain("backdrop-filter: blur(6px)");
    expect(css).toContain('.console-shell[data-ambient="ops"] .risk-stat--blocked::before');
    expect(css).not.toContain("live-pace-card");
  });
});
