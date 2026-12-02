import { expect, it } from "vitest";

import {
  compileActivityDefinitionPackage,
  defaultCapabilityRegistry,
} from "../src/index.js";
import type { ActivityDefinitionPackage } from "../src/index.js";

const compilers = defaultCapabilityRegistry.compilers;

function compile(raw: unknown) {
  return compileActivityDefinitionPackage(raw as ActivityDefinitionPackage, compilers);
}

it("reports a non-object package instead of throwing", () => {
  for (const raw of [null, 42, "package", []]) {
    expect(() => compile(raw)).not.toThrow();
    expect(compile(raw).ok).toBe(false);
  }
});

it("reports a malformed manifest instead of throwing", () => {
  for (const manifest of [null, 42, "manifest", {}, { key: "x" }, { key: 1, title: 2 }]) {
    const result = compile({ schemaVersion: 1, manifest, capabilities: {} });
    expect(result.ok).toBe(false);
    if (result.ok) continue;
    expect(result.issues.some((issue) => issue.code === "MANIFEST_INVALID")).toBe(true);
  }
});

it("reports a malformed capabilities map instead of throwing", () => {
  for (const capabilities of [null, 42, "capabilities", []]) {
    const result = compile({
      schemaVersion: 1,
      manifest: { key: "x", title: "x" },
      capabilities,
    });
    expect(result.ok).toBe(false);
    if (result.ok) continue;
    expect(result.issues.some((issue) => issue.code === "CAPABILITIES_INVALID")).toBe(true);
  }
});

it("turns a capability compiler exception into a compile issue", () => {
  for (const registration of defaultCapabilityRegistry.list()) {
    const identity = registration.manifest.identity;
    const raw = {
      schemaVersion: 1,
      manifest: { key: "x", title: "x" },
      capabilities: {
        [identity]: { schemaVersion: 1, payload: null },
      },
    };
    let result: ReturnType<typeof compile> | undefined;
    expect(() => {
      result = compile(raw);
    }).not.toThrow();
    expect(result?.ok).toBe(false);
    if (result === undefined || result.ok) continue;
    expect(result.issues.length).toBeGreaterThan(0);
  }
});
