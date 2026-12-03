import type { Tone } from "./types.js";

export interface StatusPulseProps {
  readonly label: string;
  readonly tone?: Exclude<Tone, "accent" | "info">;
}

export function StatusPulse({ label, tone = "success" }: StatusPulseProps) {
  return <span className={`status-pulse status-pulse--${tone}`}>{label}</span>;
}
