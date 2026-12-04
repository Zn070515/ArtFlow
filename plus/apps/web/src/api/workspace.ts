import { fetchActivityAnalytics, fetchActivityAnalyticsBatch } from "./analytics.js";
import type { ActivityAnalyticsResponse } from "./analytics.js";
import { apiFetch } from "./client.js";
import { fetchLiveState } from "./live.js";
import type { LiveState } from "./live.js";
import type { OpsActivitySummary } from "./ops.js";
import { fetchStudioState } from "./studio.js";
import type { StudioState } from "./studio.js";

export type { ActivityAnalyticsResponse, LiveState };
export type WorkspaceActivity = OpsActivitySummary;
export type { StudioState };

export interface WorkspaceActivityPage {
  readonly activities: readonly WorkspaceActivity[];
  readonly total: number;
  readonly nextOffset: number | null;
  readonly statusCounts: Readonly<Record<string, number>>;
}

export function fetchWorkspaceActivities(params: {
  readonly limit: number;
  readonly offset: number;
  readonly search?: string;
  readonly status?: string;
}): Promise<WorkspaceActivityPage> {
  return apiFetch<WorkspaceActivityPage>("/api/activities", {}, {
    limit: params.limit,
    offset: params.offset,
    search: params.search === undefined || params.search.trim() === "" ? undefined : params.search.trim(),
    status: params.status === undefined || params.status === "" ? undefined : params.status,
  });
}

export function fetchWorkspaceAnalytics(activityId: string): Promise<ActivityAnalyticsResponse> {
  return fetchActivityAnalytics(activityId);
}

export async function fetchWorkspaceAnalyticsBatch(
  activityIds: readonly string[],
): Promise<readonly ActivityAnalyticsResponse[]> {
  return (await fetchActivityAnalyticsBatch(activityIds)).analytics;
}

export function fetchWorkspaceLiveState(activityId: string): Promise<LiveState> {
  return fetchLiveState(activityId);
}

export function fetchWorkspaceStudioState(activityId: string): Promise<StudioState> {
  return fetchStudioState(activityId);
}
