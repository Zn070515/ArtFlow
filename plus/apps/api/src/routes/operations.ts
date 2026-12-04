import { ActivityAnalyticsBatchResponseSchema, OperationsRiskResponseSchema } from "@artflow-plus/contracts";
import { DomainError } from "@artflow-plus/domain";
import {
  getActivityAnalyticsBatch,
  getActivityFeedback,
  getOperationsRiskBoard,
  rebuildProjection,
  retryProjection,
} from "@artflow-plus/runtime";
import { Type } from "@sinclair/typebox";

import type { ApiContext } from "../http/context.js";
import { ActivityParams } from "../http/schemas.js";

const ProjectionModeParams = Type.Object({
  id: Type.String({ minLength: 1 }),
  mode: Type.Union([Type.Literal("test"), Type.Literal("rehearsal"), Type.Literal("formal")]),
});

const AnalyticsBatchQuery = Type.Object(
  { ids: Type.String({ minLength: 1, maxLength: 4_000 }) },
  { additionalProperties: false },
);

export const ANALYTICS_BATCH_LIMIT = 50;

export function registerOperationsRoutes(ctx: ApiContext): void {
  const { app, db, requestDeps } = ctx;

  app.get(
    "/api/operations/risks",
    {
      schema: { response: { 200: OperationsRiskResponseSchema } },
      config: { access: "analytics" },
    },
    async (request) => getOperationsRiskBoard(db, await requestDeps(request)),
  );

  // Workspace cards need the same per-activity view. One request for the page
  // replaces N round trips; unknown ids are skipped by the runtime.
  app.get(
    "/api/operations/analytics",
    {
      schema: {
        querystring: AnalyticsBatchQuery,
        response: { 200: ActivityAnalyticsBatchResponseSchema },
      },
      config: { access: "analytics" },
    },
    async (request) => {
      const { ids } = request.query as { ids: string };
      const activityIds = [...new Set(ids.split(",").map((id) => id.trim()).filter(Boolean))];
      if (activityIds.length === 0 || activityIds.length > ANALYTICS_BATCH_LIMIT) {
        throw new DomainError(
          "INVALID_INPUT",
          `Request between 1 and ${ANALYTICS_BATCH_LIMIT} distinct activity ids.`,
        );
      }
      return { analytics: await getActivityAnalyticsBatch(db, await requestDeps(request), activityIds) };
    },
  );

  app.post(
    "/api/activities/:id/projections/:mode/retry",
    { schema: { params: ProjectionModeParams } },
    async (request) => {
      const { id, mode } = request.params as { id: string; mode: string };
      return await retryProjection(db, await requestDeps(request), { activityId: id, mode });
    },
  );

  app.post(
    "/api/activities/:id/projections/:mode/rebuild",
    { schema: { params: ProjectionModeParams } },
    async (request) => {
      const { id, mode } = request.params as { id: string; mode: string };
      return await rebuildProjection(db, await requestDeps(request), { activityId: id, mode });
    },
  );

  app.get(
    "/api/activities/:id/feedback",
    { schema: { params: ActivityParams }, config: { access: "session" } },
    async (request) => {
      const { id } = request.params as { id: string };
      return getActivityFeedback(db, await requestDeps(request), id);
    },
  );
}
