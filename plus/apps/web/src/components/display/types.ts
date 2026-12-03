export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export interface ChartDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly tone?: Tone;
}

export interface StatItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
  readonly tone?: Tone;
}

export interface TimelineItem {
  readonly key: string;
  readonly label: string;
  readonly meta?: string;
  readonly detail?: string;
  readonly tone?: Tone;
}

export interface RankItem {
  readonly key: string;
  readonly rank: number;
  readonly label: string;
  readonly value: number;
  readonly detail?: string;
}

export interface PodiumEntry {
  readonly key: string;
  readonly rank: 1 | 2 | 3;
  readonly label: string;
  readonly value?: number;
  readonly detail?: string;
}

export interface LegendItem {
  readonly key: string;
  readonly label: string;
  readonly tone: Tone;
}

export interface HeatmapCell {
  readonly row: string;
  readonly column: string;
  readonly value: number;
  readonly tone?: Tone;
}
