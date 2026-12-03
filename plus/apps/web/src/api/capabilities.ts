import type { CapabilityManifest } from "@artflow-plus/contracts";

import { apiFetch } from "./client.js";

export type { CapabilityManifest } from "@artflow-plus/contracts";

export function fetchCapabilities(): Promise<{ capabilities: readonly CapabilityManifest[] }> {
  return apiFetch("/api/capabilities");
}
