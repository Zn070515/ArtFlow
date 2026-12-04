import type {
  ActivityAnalyticsBatchResponse,
  ActivityAnalyticsResponse,
} from "@artflow-plus/contracts";

import { apiFetch } from "./client.js";

export type {
  ActivityAnalyticsBatchResponse,
  ActivityAnalyticsResponse,
} from "@artflow-plus/contracts";

export function fetchActivityAnalytics(activityId: string): Promise<ActivityAnalyticsResponse> {
  return apiFetch<ActivityAnalyticsResponse>(`/api/activities/${encodeURIComponent(activityId)}/operations/analytics`);
}

export function fetchActivityAnalyticsBatch(
  activityIds: readonly string[],
): Promise<ActivityAnalyticsBatchResponse> {
  if (activityIds.length === 0) return Promise.resolve({ analytics: [] });
  const ids = activityIds.map((id) => encodeURIComponent(id)).join(",");
  return apiFetch<ActivityAnalyticsBatchResponse>(`/api/operations/analytics?ids=${ids}`);
}
