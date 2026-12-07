import type {
  Database,
  StoredMaterial,
  StoredMaterialUploadSession,
} from "@artflow-plus/db";
import {
  deleteMaterialUploadSession,
  getActiveMaterialUploadSessionForUpdate,
  getActivityForUpdate,
  getMaterialByIdForUpdate,
  getMaterialUploadSession,
  getMaterialUploadSessionForUpdate,
  getRegistration,
  insertMaterialUploadSession,
  updateMaterialUploadSessionProgress,
  updateMaterialUploadSessionStatus,
} from "@artflow-plus/db";
import { canActFor, DomainError, MAX_MATERIAL_UPLOAD_BYTES } from "@artflow-plus/domain";
import { open, rm, stat, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Kysely } from "kysely";

import { attachMaterialContent } from "./material-service.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";

/** One PATCH is bounded; the client's chunk size is a hint, not a trust boundary. */
export const MAX_MATERIAL_UPLOAD_CHUNK_BYTES = 16 * 1024 * 1024;
export const MAX_ACTIVE_MATERIAL_UPLOADS_PER_ACTOR = 3;
const UPLOAD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface MaterialUploadSessionView {
  readonly id: string;
  readonly materialId: string;
  readonly byteLength: number;
  readonly offset: number;
  readonly status: StoredMaterialUploadSession["status"];
}

function view(session: StoredMaterialUploadSession): MaterialUploadSessionView {
  return {
    id: session.id,
    materialId: session.materialId,
    byteLength: session.expectedBytes,
    offset: session.receivedBytes,
    status: session.status,
  };
}

function requireActive(activity: { readonly status: string }): void {
  if (activity.status !== "active") {
    throw new DomainError("ACTIVITY_NOT_ACTIVE", "Material uploads require an active activity.");
  }
}

function staffMayManage(deps: RuntimeDeps): boolean {
  const actor = runtimeActor(deps);
  return (
    actor.permissions.includes("*") ||
    actor.permissions.includes("materials.manage") ||
    actor.permissions.includes("materials.review")
  );
}

function canManage(
  material: StoredMaterial,
  registration: { readonly participantId: string },
  deps: RuntimeDeps,
): boolean {
  const actor = runtimeActor(deps);
  return (
    material.ownerActorId === actor.actorId ||
    canActFor(actor, registration.participantId, "materials.manage") ||
    staffMayManage(deps)
  );
}

function canUseSession(session: StoredMaterialUploadSession, deps: RuntimeDeps): boolean {
  return session.actorId === runtimeActor(deps).actorId || staffMayManage(deps);
}

function isExpired(session: StoredMaterialUploadSession, now: number): boolean {
  return Date.parse(session.expiresAt) <= now;
}

async function safeRemove(path: string): Promise<void> {
  await rm(path, { force: true }).catch(() => undefined);
}

export interface CreateMaterialUploadSessionInput {
  readonly activityId: string;
  readonly materialId: string;
  readonly byteLength: number;
}

/**
 * Creates (or reuses) the single active session for a staging material. The
 * unique partial index in 0054 is the final arbiter if two requests race.
 */
export async function createMaterialUploadSession(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: CreateMaterialUploadSessionInput,
): Promise<MaterialUploadSessionView> {
  const actor = runtimeActor(deps);
  let createdPath: string | undefined;
  try {
    const result = await db.transaction().execute(async (trx) => {
      const activity = await getActivityForUpdate(trx, input.activityId);
      if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
      requireActive(activity);
      const material = await getMaterialByIdForUpdate(trx, input.materialId);
      if (material === null || material.activityId !== input.activityId) {
        throw new DomainError("NOT_FOUND", "Material was not found.");
      }
      if (material.contentReady === true) {
        throw new DomainError("INVALID_TRANSITION", "This material already has stored content.");
      }
      if (
        input.byteLength !== material.byteLength ||
        !Number.isSafeInteger(input.byteLength) ||
        input.byteLength < 1 ||
        input.byteLength > MAX_MATERIAL_UPLOAD_BYTES
      ) {
        throw new DomainError("MATERIAL_NOT_ALLOWED", "The upload length does not match the registered material.");
      }
      const registration = await getRegistration(trx, material.registrationId);
      if (registration === null || registration.activityId !== input.activityId) {
        throw new DomainError("NOT_FOUND", "Material was not found.");
      }
      if (!canManage(material, registration, deps)) {
        throw new DomainError("FORBIDDEN", "The actor cannot upload content for this material.");
      }

      const now = Date.now();
      const existing = await getActiveMaterialUploadSessionForUpdate(trx, material.id);
      if (existing !== null) {
        if (!isExpired(existing, now)) {
          if (existing.actorId !== actor.actorId) {
            throw new DomainError("INVALID_TRANSITION", "Another actor is uploading this material.");
          }
          if (existing.status === "receiving") return view(existing);
          // Never delete a finalizing session's staging file: the finalize
          // command may be reading it right now. The caller can HEAD and wait,
          // or retry after the finalize resolves.
          if (existing.status === "finalizing") {
            throw new DomainError("INVALID_TRANSITION", "This upload is still being finalized.");
          }
        }
        // Expired or failed sessions have no in-flight finalize; their staging
        // file is safe to remove before a fresh session takes their place.
        await deleteMaterialUploadSession(trx, existing.id);
        await safeRemove(existing.tempPath);
      }

      const active = await trx
        .selectFrom("material_upload_session")
        .select((expression) => expression.fn.countAll<number>().as("count"))
        .where("actor_id", "=", actor.actorId)
        .where("status", "in", ["receiving", "finalizing"])
        .executeTakeFirst();
      if (Number(active?.count ?? 0) >= MAX_ACTIVE_MATERIAL_UPLOADS_PER_ACTOR) {
        throw new DomainError(
          "INVALID_TRANSITION",
          `At most ${MAX_ACTIVE_MATERIAL_UPLOADS_PER_ACTOR} uploads may be active at once.`,
        );
      }

      const id = `upload-${randomUUID()}`;
      const tempPath = join(tmpdir(), `artflow-upload-${id}`);
      const handle = await open(tempPath, "w");
      await handle.close();
      createdPath = tempPath;
      const nowIso = deps.now();
      const session: StoredMaterialUploadSession = {
        id,
        materialId: material.id,
        activityId: input.activityId,
        actorId: actor.actorId,
        expectedBytes: input.byteLength,
        receivedBytes: 0,
        tempPath,
        status: "receiving",
        lastError: null,
        expiresAt: new Date(now + UPLOAD_SESSION_TTL_MS).toISOString(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        await insertMaterialUploadSession(trx, session);
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          (error as { code?: unknown }).code === "23505"
        ) {
          throw new DomainError(
            "INVALID_TRANSITION",
            "Another upload session already exists for this material.",
          );
        }
        throw error;
      }
      return view(session);
    });
    createdPath = undefined;
    return result;
  } catch (error) {
    if (createdPath !== undefined) await safeRemove(createdPath);
    throw error;
  }
}

export interface MaterialUploadSessionState {
  readonly uploadId: string;
  readonly offset: number;
  readonly byteLength: number;
  readonly status: StoredMaterialUploadSession["status"];
}

export async function readMaterialUploadSession(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly uploadId: string },
): Promise<MaterialUploadSessionState> {
  const actor = runtimeActor(deps);
  const result = await db.transaction().execute(async (trx) => {
    const session = await getMaterialUploadSessionForUpdate(trx, input.uploadId);
    if (
      session === null ||
      session.activityId !== input.activityId ||
      (session.actorId !== actor.actorId && !staffMayManage(deps))
    ) {
      return { kind: "not-found" } as const;
    }
    // A completed upload stays completed after the TTL: expiring it would make
    // a successful material look like a missing session. Finalizing is also
    // checked first so a slow finalize is not expired while it is reading the
    // staging file.
    if (session.status === "completed" || session.status === "finalizing") {
      return { kind: "state", offset: session.expectedBytes } as const;
    }
    if (isExpired(session, Date.now())) {
      await updateMaterialUploadSessionStatus(trx, session.id, "expired");
      return { kind: "expired", tempPath: session.tempPath } as const;
    }
    // A failed finalize is terminal for this session. Returning its offset
    // would make a client treat a missing material as uploaded; force a new
    // session instead.
    if (session.status === "failed" || session.status === "expired") {
      return { kind: "failed" } as const;
    }
    // A crash after the file write but before the offset commit leaves extra
    // bytes; the reverse leaves the database ahead of the file. Reconcile both
    // under the row lock before telling the client where to resume.
    let size = 0;
    try {
      size = (await stat(session.tempPath)).size;
    } catch {
      const handle = await open(session.tempPath, "w");
      await handle.close();
    }
    let offset = session.receivedBytes;
    if (size < offset) {
      offset = size;
      await updateMaterialUploadSessionProgress(trx, session.id, offset);
    } else if (size > offset) {
      await truncate(session.tempPath, offset);
    }
    return { kind: "state", offset } as const;
  });
  if (result.kind === "not-found" || result.kind === "failed") {
    throw new DomainError("NOT_FOUND", "The upload session was not found.");
  }
  if (result.kind === "expired") {
    await safeRemove(result.tempPath);
    throw new DomainError("NOT_FOUND", "The upload session has expired.");
  }
  const session = await getMaterialUploadSession(db, input.uploadId);
  if (session === null) throw new DomainError("NOT_FOUND", "The upload session was not found.");
  return {
    uploadId: session.id,
    offset: result.offset,
    byteLength: session.expectedBytes,
    status: session.status,
  };
}

export interface AppendMaterialUploadChunkInput {
  readonly activityId: string;
  readonly uploadId: string;
  readonly offset: number;
  readonly bytes: Uint8Array;
}

export interface AppendMaterialUploadChunkResult {
  readonly offset: number;
  readonly completed: boolean;
}

export async function appendMaterialUploadChunk(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: AppendMaterialUploadChunkInput,
): Promise<AppendMaterialUploadChunkResult> {
  if (!Number.isSafeInteger(input.offset) || input.offset < 0) {
    throw new DomainError("INVALID_INPUT", "The upload offset is invalid.");
  }
  if (input.bytes.byteLength > MAX_MATERIAL_UPLOAD_CHUNK_BYTES) {
    throw new DomainError("PAYLOAD_TOO_LARGE", "The upload chunk exceeds the server limit.");
  }
  const actor = runtimeActor(deps);

  const result = await db.transaction().execute(async (trx) => {
    const session = await getMaterialUploadSessionForUpdate(trx, input.uploadId);
    if (
      session === null ||
      session.activityId !== input.activityId ||
      (session.actorId !== actor.actorId && !staffMayManage(deps))
    ) {
      return { kind: "not-found" } as const;
    }
    // Terminal states are checked before expiry: a completed upload must stay
    // readable after the TTL, and a finalizing session must not have its
    // staging file deleted while the finalize command is reading it.
    if (session.status === "completed") {
      return { kind: "completed", offset: session.expectedBytes } as const;
    }
    if (session.status === "finalizing") {
      // A retry after a finalize crash: an empty PATCH re-runs the idempotent
      // command instead of appending another chunk.
      if (session.receivedBytes === session.expectedBytes && input.bytes.byteLength === 0) {
        return { kind: "finalize", session } as const;
      }
      return { kind: "conflict", offset: session.receivedBytes } as const;
    }
    if (isExpired(session, Date.now())) {
      await updateMaterialUploadSessionStatus(trx, session.id, "expired");
      return { kind: "expired", tempPath: session.tempPath } as const;
    }
    if (session.status === "failed") {
      if (session.receivedBytes === session.expectedBytes && input.bytes.byteLength === 0) {
        return { kind: "finalize", session } as const;
      }
      return { kind: "conflict", offset: session.receivedBytes } as const;
    }
    if (session.status !== "receiving") {
      return { kind: "conflict", offset: session.receivedBytes } as const;
    }
    if (session.receivedBytes === session.expectedBytes) {
      if (input.bytes.byteLength === 0) {
        await updateMaterialUploadSessionStatus(trx, session.id, "finalizing");
        return { kind: "finalize", session } as const;
      }
      return { kind: "conflict", offset: session.receivedBytes } as const;
    }
    if (input.offset !== session.receivedBytes) {
      return { kind: "conflict", offset: session.receivedBytes } as const;
    }
    const next = input.offset + input.bytes.byteLength;
    if (next > session.expectedBytes) {
      return { kind: "too-large", offset: session.receivedBytes } as const;
    }
    let handle;
    try {
      handle = await open(session.tempPath, "r+");
    } catch {
      // The staging file vanished. Tell the client to restart from zero rather
      // than writing a hole at the current offset.
      return { kind: "conflict", offset: 0 } as const;
    }
    try {
      await handle.write(input.bytes, 0, input.bytes.byteLength, input.offset);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await updateMaterialUploadSessionProgress(trx, session.id, next);
    if (next === session.expectedBytes) {
      await updateMaterialUploadSessionStatus(trx, session.id, "finalizing");
      return {
        kind: "finalize",
        session: { ...session, receivedBytes: next, status: "finalizing" },
      } as const;
    }
    return { kind: "appended", offset: next } as const;
  });

  if (result.kind === "not-found") {
    throw new DomainError("NOT_FOUND", "The upload session was not found.");
  }
  if (result.kind === "expired") {
    await safeRemove(result.tempPath);
    throw new DomainError("NOT_FOUND", "The upload session has expired.");
  }
  if (result.kind === "conflict") {
    throw new DomainError("INVALID_TRANSITION", "The upload offset is stale.", { offset: result.offset });
  }
  if (result.kind === "too-large") {
    throw new DomainError("PAYLOAD_TOO_LARGE", "The chunk crosses the upload length.", {
      offset: result.offset,
    });
  }
  if (result.kind === "completed") {
    return { offset: result.offset, completed: true };
  }
  if (result.kind === "finalize") {
    await finalizeMaterialUploadSession(db, deps, result.session);
    return { offset: result.session.expectedBytes, completed: true };
  }
  return { offset: result.offset, completed: false };
}

async function finalizeMaterialUploadSession(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  session: StoredMaterialUploadSession,
): Promise<void> {
  try {
    await attachMaterialContent(db, deps, {
      commandId: `material-content-${session.id}`,
      activityId: session.activityId,
      materialId: session.materialId,
      tempPath: session.tempPath,
      byteLength: session.expectedBytes,
    });
    await db.transaction().execute(async (trx) => {
      await updateMaterialUploadSessionStatus(trx, session.id, "completed");
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The upload could not be finalized.";
    await db.transaction().execute(async (trx) => {
      await updateMaterialUploadSessionStatus(trx, session.id, "failed", message);
    }).catch(() => undefined);
    throw error;
  }
}

export type TerminateUploadSessionResult = "terminated" | "not-found" | "finalizing";

export async function terminateMaterialUploadSession(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly uploadId: string },
): Promise<TerminateUploadSessionResult> {
  const actor = runtimeActor(deps);
  const result = await db.transaction().execute(async (trx) => {
    const found = await getMaterialUploadSessionForUpdate(trx, input.uploadId);
    if (
      found === null ||
      found.activityId !== input.activityId ||
      (found.actorId !== actor.actorId && !staffMayManage(deps))
    ) {
      return { kind: "not-found" } as const;
    }
    // Deleting the staging file while `attachMaterialContent` reads it would
    // turn a valid finalize into ENOENT.
    if (found.status === "finalizing") return { kind: "finalizing" } as const;
    await deleteMaterialUploadSession(trx, found.id);
    return { kind: "terminated", tempPath: found.tempPath } as const;
  });
  if (result.kind === "terminated") await safeRemove(result.tempPath);
  return result.kind;
}
