import { apiFetch } from "./client.js";

export interface CapabilityManifest {
  readonly identity: string;
  readonly version: string;
  readonly dependencies: readonly string[];
  readonly conflicts: readonly string[];
  readonly definitionSchemaVersion: number;
  readonly surfaces: readonly string[];
}

export function fetchCapabilities(): Promise<{ capabilities: readonly CapabilityManifest[] }> {
  return apiFetch("/api/capabilities");
}
