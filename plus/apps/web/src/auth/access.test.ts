import { describe, expect, it } from "vitest";

import { hasAnalyticsAccess, hasOpsAccess } from "./SessionProvider.js";

function session(permissions: readonly string[]) {
  return { actor: { permissions } } as unknown as Parameters<typeof hasOpsAccess>[0];
}

describe("Ops access", () => {
  it.each([
    "schedule.manage",
    "resources.manage",
    "teams.manage",
    "teams.roster.correct",
    "registration.roster.finalize",
    "incident.manage",
    "materials.manage",
  ])("lets a specialist with %s reach the Ops surface", (permission) => {
    expect(hasOpsAccess(session([permission]))).toBe(true);
  });

  it("does not grant analytics to a schedule-only specialist", () => {
    expect(hasOpsAccess(session(["schedule.manage"]))).toBe(true);
    expect(hasAnalyticsAccess(session(["schedule.manage"]))).toBe(false);
  });

  it("still rejects a participant", () => {
    expect(hasOpsAccess(session([]))).toBe(false);
  });
});
