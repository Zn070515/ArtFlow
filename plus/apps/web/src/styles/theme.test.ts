import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readAllStyles } from "./read-styles.js";

const stylesDirectory = join(process.cwd(), "src", "styles");

describe("ArtFlow visual theme styles", () => {
  it("declares the dark graphite and afterglow themes only", async () => {
    const tokens = await readFile(`${stylesDirectory}/tokens.css`, "utf8");
    const themes = await readFile(`${stylesDirectory}/themes.css`, "utf8");
    const global = await readAllStyles(stylesDirectory);

    expect(tokens).toContain('"./themes.css"');
    expect(themes).not.toContain('[data-theme="paper"]');
    expect(themes).toContain('[data-theme="graphite"]');
    expect(themes).toContain('[data-theme="afterglow"]');
    expect(themes).toContain("--color-surface-raised");
    expect(global).toContain(".console-shell");
    expect(global).toContain(".console-table-wrap");
  });

  it("declares the color scheme early and brands native controls", async () => {
    const themes = await readFile(`${stylesDirectory}/themes.css`, "utf8");
    const html = await readFile(join(process.cwd(), "index.html"), "utf8");

    expect(html).toContain('<meta name="color-scheme" content="dark" />');
    expect(themes).toContain("accent-color: var(--color-accent)");
  });

  it("keeps the default Console surfaces opaque and scopes Ambient glass", async () => {
    const global = await readAllStyles(stylesDirectory);
    const ambientStart = global.indexOf("/* Ambient OS");
    const consoleCss = global.slice(global.indexOf(".console-shell"), ambientStart);

    expect(consoleCss).not.toContain("backdrop-filter: blur");
    expect(consoleCss).not.toContain("color: var(--ink)");
    expect(consoleCss).not.toContain("rgba(232, 180, 90");
    expect(consoleCss).toContain("min-height: 100vh");
    expect(global).toContain('[data-ambient="workspace"]');
    expect(global).toContain("backdrop-filter: blur");
  });

  it("keeps standalone auth switches spaced and the login stack compact", async () => {
    const global = await readAllStyles(stylesDirectory);

    expect(global).toMatch(/\.auth-switch\s*\{[^}]*margin-top:\s*18px/s);
    expect(global).toMatch(/\.auth-switch-group \.auth-switch\s*\{[^}]*margin-top:\s*0/s);
  });

  it("keeps Console styling on semantic tokens", async () => {
    const global = await readAllStyles(stylesDirectory);

    expect(global).not.toContain("var(--muted, #666)");
    expect(global).not.toContain("var(--line, #ddd)");
    expect(global).toContain("font-variant-numeric: tabular-nums");
    expect(global).toContain("var(--color-focus)");
  });

  it("defines the default Portal theme at the root and scopes legacy aliases to themes", async () => {
    const themes = await readFile(`${stylesDirectory}/themes.css`, "utf8");
    const aliases = await readFile(`${stylesDirectory}/legacy-aliases.css`, "utf8");

    expect(themes).toMatch(/:root,\s*\[data-theme="afterglow"\]/);
    expect(aliases).not.toContain(":root {");
    expect(aliases).toContain(':is([data-theme="graphite"], [data-theme="afterglow"])');
  });

  it("removes keyboard reachability from a closed mobile sidebar", async () => {
    const global = await readAllStyles(stylesDirectory);

    expect(global).toContain("visibility: hidden");
    expect(global).toContain("pointer-events: none");
    expect(global).toContain(".console-sidebar.is-open");
    expect(global).toContain("visibility: visible");
  });
});
