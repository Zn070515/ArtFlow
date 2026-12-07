import type { ApiContext } from "../http/context.js";
import { DomainError, MAX_MATERIAL_UPLOAD_BYTES } from "@artflow-plus/domain";
import { appendMaterialUploadChunk, attachMaterialContent, createMaterialUploadSession, finalizeRoster, getMyRegistration, getRegistrationDetail, getRosterForReview, issueSupplementGrant, listRegistrationsForReview, MAX_MATERIAL_UPLOAD_CHUNK_BYTES, readMaterialContent, readMaterialForActor, readMaterialUploadSession, reopenRoster, reviewMaterial, reviewRegistration, saveRegistrationAnswer, startRegistration, submitRegistration, terminateMaterialUploadSession, uploadMaterial } from "@artflow-plus/runtime";
import { ActivityParams, AnswerBody, MaterialBody, MaterialParams, MaterialUploadParams, RegistrationBody, RegistrationMaterialParams, RegistrationParams, ReopenRosterBody, ReviewMaterialBody, ReviewRegistrationBody, SubmitBody } from "../http/schemas.js";
import { requireIdempotency } from "../http/helpers.js";
import { parseRange } from "../http/range.js";
import { readBoundedBody, receiveUpload, removeUpload } from "../http/upload.js";
import type { Readable } from "node:stream";

const TUS_VERSION = "1.0.0";

function uploadLocation(activityId: string, materialId: string, uploadId: string): string {
  return `/api/activities/${encodeURIComponent(activityId)}/materials/${encodeURIComponent(materialId)}/uploads/${encodeURIComponent(uploadId)}`;
}

export function registerRegistrationRoutes(ctx: ApiContext): void {
  const {
    app, db, deps, baseDeps, registry, packs, rateLimiter, isProduction,
    sessionSecret, enableRuntimeFacts,
    setSessionCookies, clearSessionCookies, publicActor, requestSession,
    requestActor, requestDeps, requireStudio, requireOperationsReader,
    requireReadAccess, requireSessionManager, publicDeps, judgeScoreDeps,
    requireRateLimit, requirePublicRateLimit, routeRound,
  } = ctx;

  app.get(
    "/api/activities/:id/registrations/mine",
    { schema: { params: ActivityParams }, config: { access: "session" } },
    async (request) => {
      const { id } = request.params as { id: string };
      const registration = await getMyRegistration(db, await requestDeps(request), id);
      if (registration === null) {
        throw new DomainError("NOT_FOUND", "You have no registration for this activity.");
      }
      return registration;
    },
  );

  app.get(
    "/api/activities/:id/registrations/:registrationId",
    { schema: { params: RegistrationParams }, config: { access: "session" } },
    async (request) => {
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      return getRegistrationDetail(db, await requestDeps(request), id, registrationId);
    },
  );

  app.get(
    "/api/activities/:id/registrations",
    { schema: { params: ActivityParams }, config: { access: "session" } },
    async (request) => {
      const { id } = request.params as { id: string };
      return {
        registrations: await listRegistrationsForReview(db, await requestDeps(request), id),
      };
    },
  );

  app.get(
    "/api/activities/:id/roster",
    { schema: { params: ActivityParams }, config: { access: "session" } },
    async (request) => {
      const { id } = request.params as { id: string };
      return { roster: await getRosterForReview(db, await requestDeps(request), id) };
    },
  );

  app.post(
    "/api/activities/:id/registrations",
    { schema: { params: ActivityParams, body: RegistrationBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id } = request.params as { id: string };
      const body = request.body as { participantId?: string };
      const actor = await requestActor(request);
      const outcome = await startRegistration(db, { ...deps, actor }, {
        commandId,
        activityId: id,
        participantId: body.participantId ?? actor.actorId,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.patch(
    "/api/activities/:id/registrations/:registrationId",
    { schema: { params: RegistrationParams, body: AnswerBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as { expectedRevision: number; questionKey: string; value: unknown };
      const outcome = await saveRegistrationAnswer(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        expectedRevision: body.expectedRevision,
        questionKey: body.questionKey,
        value: body.value,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.patch(
    "/api/activities/:id/registrations/:registrationId/answers",
    { schema: { params: RegistrationParams, body: AnswerBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as { expectedRevision: number; questionKey: string; value: unknown };
      const outcome = await saveRegistrationAnswer(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        expectedRevision: body.expectedRevision,
        questionKey: body.questionKey,
        value: body.value,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/registrations/:registrationId/submit",
    { schema: { params: RegistrationParams, body: SubmitBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as { expectedRevision: number };
      const outcome = await submitRegistration(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        expectedRevision: body.expectedRevision,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/registrations/:registrationId/review",
    { schema: { params: RegistrationParams, body: ReviewRegistrationBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as {
        expectedRevision: number;
        status: "approved" | "need_supplement" | "rejected";
        note: string;
      };
      const outcome = await reviewRegistration(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        expectedRevision: body.expectedRevision,
        status: body.status,
        note: body.note,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/registrations/:registrationId/supplement",
    { schema: { params: RegistrationParams } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as { allowedKeys: string[] };
      if (!Array.isArray(body.allowedKeys)) {
        throw new DomainError("INVALID_INPUT", "allowedKeys must be an array.");
      }
      const outcome = await issueSupplementGrant(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        allowedKeys: body.allowedKeys,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/roster/finalize",
    { schema: { params: ActivityParams, body: SubmitBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id } = request.params as { id: string };
      const body = request.body as { expectedRevision: number };
      const outcome = await finalizeRoster(db, await requestDeps(request), {
        commandId,
        activityId: id,
        expectedRevision: body.expectedRevision,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/roster/reopen",
    { schema: { params: ActivityParams, body: ReopenRosterBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id } = request.params as { id: string };
      const body = request.body as { expectedRevision: number; reason: string };
      const outcome = await reopenRoster(db, await requestDeps(request), {
        commandId,
        activityId: id,
        expectedRevision: body.expectedRevision,
        reason: body.reason,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/materials",
    { schema: { params: ActivityParams, body: MaterialBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id } = request.params as { id: string };
      const body = request.body as {
        registrationId?: string;
        questionKey: string;
        originalName: string;
        contentType: string;
        byteLength: number;
      };
      const outcome = await uploadMaterial(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId: body.registrationId ?? "",
        questionKey: body.questionKey,
        originalName: body.originalName,
        contentType: body.contentType,
        byteLength: body.byteLength,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/registrations/:registrationId/materials",
    { schema: { params: RegistrationParams, body: MaterialBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, registrationId } = request.params as { id: string; registrationId: string };
      const body = request.body as {
        questionKey: string;
        originalName: string;
        contentType: string;
        byteLength: number;
      };
      const outcome = await uploadMaterial(db, await requestDeps(request), {
        commandId,
        activityId: id,
        registrationId,
        questionKey: body.questionKey,
        originalName: body.originalName,
        contentType: body.contentType,
        byteLength: body.byteLength,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.get(
    "/api/activities/:id/materials/:materialId",
    { schema: { params: MaterialParams }, config: { access: "session" } },
    async (request) => {
      const { id, materialId } = request.params as { id: string; materialId: string };
      return readMaterialForActor(db, {
        activityId: id,
        materialId,
        actor: await requestActor(request),
      });
    },
  );

  app.get(
    "/api/activities/:id/materials/:materialId/content",
    { schema: { params: MaterialParams }, config: { access: "session" } },
    async (request, reply) => {
      const { id, materialId } = request.params as { id: string; materialId: string };
      const size = (await readMaterialForActor(db, {
        activityId: id,
        materialId,
        actor: await requestActor(request),
      })).byteLength;
      const range = parseRange(request.headers.range, size);
      if (range === "invalid") {
        return reply
          .code(416)
          .header("content-range", `bytes */${size}`)
          .send();
      }
      const { material, stream } = await readMaterialContent(db, await requestDeps(request), {
        activityId: id,
        materialId,
        actor: await requestActor(request),
        ...(range === null ? {} : { range }),
      });
      reply
        .type(material.contentType)
        .header("accept-ranges", "bytes")
        .header("cache-control", "private, no-store");
      if (range === null) {
        return reply.header("content-length", String(size)).send(stream);
      }
      return reply
        .code(206)
        .header("content-range", `bytes ${range.start}-${range.end}/${size}`)
        .header("content-length", String(range.end - range.start + 1))
        .send(stream);
    },
  );

  app.put(
    "/api/activities/:id/materials/:materialId/content",
    { schema: { params: MaterialParams } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, materialId } = request.params as { id: string; materialId: string };
      const body = request.body;
      if (body === null || typeof body !== "object" || !("pipe" in body)) {
        throw new DomainError("INVALID_INPUT", "Material content must be sent as application/octet-stream.");
      }
      const upload = await receiveUpload(body as Readable, MAX_MATERIAL_UPLOAD_BYTES);
      try {
        const outcome = await attachMaterialContent(db, await requestDeps(request), {
          commandId,
          activityId: id,
          materialId,
          tempPath: upload.path,
          byteLength: upload.size,
        });
        return reply.status(outcome.status).send(outcome.body);
      } finally {
        await removeUpload(upload);
      }
    },
  );

  // tus 1.0 subset: creation, HEAD offset, sequential PATCH, termination.
  // The client is tus-js-client; the server deliberately implements only the
  // surface ArtFlow needs (no parallel chunks, checksum or concatenation).
  app.options(
    "/api/activities/:id/materials/:materialId/uploads",
    { schema: { params: MaterialParams } },
    async (_request, reply) => {
      reply
        .header("tus-resumable", TUS_VERSION)
        .header("tus-version", TUS_VERSION)
        .header("tus-extension", "creation,termination")
        .header("tus-max-size", String(MAX_MATERIAL_UPLOAD_BYTES))
        .header("cache-control", "no-store");
      return reply.status(204).send();
    },
  );

  app.post(
    "/api/activities/:id/materials/:materialId/uploads",
    { schema: { params: MaterialParams } },
    async (request, reply) => {
      if (request.headers["tus-resumable"] !== TUS_VERSION) {
        throw new DomainError("INVALID_INPUT", "Tus-Resumable must be 1.0.0.");
      }
      const { id, materialId } = request.params as { id: string; materialId: string };
      const rawLength = request.headers["upload-length"];
      const byteLength = Number(Array.isArray(rawLength) ? rawLength[0] : rawLength);
      if (!Number.isSafeInteger(byteLength) || byteLength < 1) {
        throw new DomainError("INVALID_INPUT", "Upload-Length must be a positive integer.");
      }
      const session = await createMaterialUploadSession(db, await requestDeps(request), {
        activityId: id,
        materialId,
        byteLength,
      });
      reply
        .header("tus-resumable", TUS_VERSION)
        .header("location", uploadLocation(id, materialId, session.id))
        .header("upload-offset", String(session.offset))
        .header("cache-control", "no-store");
      return reply.status(201).send();
    },
  );

  app.head(
    "/api/activities/:id/materials/:materialId/uploads/:uploadId",
    { schema: { params: MaterialUploadParams } },
    async (request, reply) => {
      if (request.headers["tus-resumable"] !== TUS_VERSION) {
        throw new DomainError("INVALID_INPUT", "Tus-Resumable must be 1.0.0.");
      }
      const { id, uploadId } = request.params as { id: string; uploadId: string };
      const state = await readMaterialUploadSession(db, await requestDeps(request), {
        activityId: id,
        uploadId,
      });
      reply
        .header("tus-resumable", TUS_VERSION)
        .header("upload-offset", String(state.offset))
        .header("upload-length", String(state.byteLength))
        .header("cache-control", "no-store");
      return reply.status(204).send();
    },
  );

  app.patch(
    "/api/activities/:id/materials/:materialId/uploads/:uploadId",
    { schema: { params: MaterialUploadParams } },
    async (request, reply) => {
      if (request.headers["tus-resumable"] !== TUS_VERSION) {
        throw new DomainError("INVALID_INPUT", "Tus-Resumable must be 1.0.0.");
      }
      const contentType = String(request.headers["content-type"] ?? "").split(";")[0]?.trim();
      if (contentType !== "application/offset+octet-stream") {
        throw new DomainError("INVALID_INPUT", "PATCH requires application/offset+octet-stream.");
      }
      const rawOffset = request.headers["upload-offset"];
      const offset = Number(Array.isArray(rawOffset) ? rawOffset[0] : rawOffset);
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new DomainError("INVALID_INPUT", "Upload-Offset must be a non-negative integer.");
      }
      const body = request.body;
      if (body === null || typeof body !== "object" || !("pipe" in body)) {
        throw new DomainError("INVALID_INPUT", "Upload chunks must be sent as application/offset+octet-stream.");
      }
      const { id, uploadId } = request.params as { id: string; uploadId: string };
      const bytes = await readBoundedBody(body as Readable, MAX_MATERIAL_UPLOAD_CHUNK_BYTES);
      try {
        const result = await appendMaterialUploadChunk(db, await requestDeps(request), {
          activityId: id,
          uploadId,
          offset,
          bytes,
        });
        return reply
          .header("tus-resumable", TUS_VERSION)
          .header("upload-offset", String(result.offset))
          .status(204)
          .send();
      } catch (error) {
        if (error instanceof DomainError) {
          const details = error.details;
          const current =
            typeof details === "object" && details !== null && "offset" in details
              ? (details as { offset?: unknown }).offset
              : undefined;
          if (typeof current === "number") reply.header("upload-offset", String(current));
        }
        throw error;
      }
    },
  );

  app.delete(
    "/api/activities/:id/materials/:materialId/uploads/:uploadId",
    { schema: { params: MaterialUploadParams } },
    async (request, reply) => {
      if (request.headers["tus-resumable"] !== TUS_VERSION) {
        throw new DomainError("INVALID_INPUT", "Tus-Resumable must be 1.0.0.");
      }
      const { id, uploadId } = request.params as { id: string; uploadId: string };
      const result = await terminateMaterialUploadSession(db, await requestDeps(request), {
        activityId: id,
        uploadId,
      });
      if (result === "not-found") {
        throw new DomainError("NOT_FOUND", "The upload session was not found.");
      }
      if (result === "finalizing") {
        throw new DomainError("INVALID_TRANSITION", "This upload is still being finalized.");
      }
      return reply.header("tus-resumable", TUS_VERSION).status(204).send();
    },
  );

  app.post(
    "/api/activities/:id/materials/:materialId/review",
    { schema: { params: MaterialParams, body: ReviewMaterialBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, materialId } = request.params as { id: string; materialId: string };
      const body = request.body as {
        expectedRevision: number;
        status: "approved" | "needs_supplement";
        note: string;
      };
      const outcome = await reviewMaterial(db, await requestDeps(request), {
        commandId,
        activityId: id,
        materialId,
        expectedRevision: body.expectedRevision,
        status: body.status,
        note: body.note,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );

  app.post(
    "/api/activities/:id/registrations/:registrationId/materials/:materialId/review",
    { schema: { params: RegistrationMaterialParams, body: ReviewMaterialBody } },
    async (request, reply) => {
      const commandId = requireIdempotency(request);
      const { id, materialId } = request.params as { id: string; materialId: string };
      const body = request.body as {
        expectedRevision: number;
        status: "approved" | "needs_supplement";
        note: string;
      };
      const outcome = await reviewMaterial(db, await requestDeps(request), {
        commandId,
        activityId: id,
        materialId,
        expectedRevision: body.expectedRevision,
        status: body.status,
        note: body.note,
      });
      return reply.status(outcome.status).send(outcome.body);
    },
  );
}
