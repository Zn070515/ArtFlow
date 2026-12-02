import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import type { Readable } from "node:stream";

import type { Database } from "@artflow-plus/db";
import {
  deleteCoverOrphan,
  findActivityCover,
  getActivity,
  getActivityByPublicCode,
  getActivityForUpdate,
  insertCoverOrphan,
  listCoverOrphansDue,
  recordCoverOrphanFailure,
  upsertActivityCover,
  type StoredActivityCover,
} from "@artflow-plus/db";
import { DomainError, requirePermission } from "@artflow-plus/domain";
import type { Kysely } from "kysely";

import { executeCommand, type CommandOutcome } from "./command.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";
import type { MaterialStorage } from "./material-storage.js";

export const MAX_COVER_UPLOAD_BYTES = 5 * 1024 * 1024;

const CONTENT_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export interface SaveActivityCoverInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly contentType: string;
  readonly tempPath: string;
  readonly byteLength: number;
}

async function hasImageSignature(path: string, contentType: string): Promise<boolean> {
  const handle = await open(path, "r");
  try {
    const header = Buffer.alloc(12);
    await handle.read(header, 0, header.length, 0);
    if (contentType === "image/png") return header.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (contentType === "image/jpeg") return header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    return header.subarray(0, 4).toString("ascii") === "RIFF" &&
      header.subarray(8, 12).toString("ascii") === "WEBP";
  } finally {
    await handle.close();
  }
}

function extension(contentType: string): string {
  const value = CONTENT_EXTENSIONS[contentType.toLowerCase()];
  if (value === undefined) {
    throw new DomainError("INVALID_INPUT", "A cover must be a PNG, JPEG, or WebP image.");
  }
  return value;
}

export async function saveActivityCover(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: SaveActivityCoverInput,
): Promise<CommandOutcome<StoredActivityCover>> {
  const actor = runtimeActor(deps);
  const storage = deps.materialStorage;
  if (storage === undefined) {
    throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", "Cover storage is not configured.");
  }
  if (!Number.isInteger(input.byteLength) || input.byteLength <= 0 || input.byteLength > MAX_COVER_UPLOAD_BYTES) {
    throw new DomainError("PAYLOAD_TOO_LARGE", `A cover must be between 1 and ${MAX_COVER_UPLOAD_BYTES} bytes.`);
  }
  const ext = extension(input.contentType);
  if (!(await hasImageSignature(input.tempPath, input.contentType.toLowerCase()))) {
    throw new DomainError("INVALID_INPUT", "The cover bytes do not match the declared image type.");
  }
  const storageKey = `private/${input.activityId}/cover-${randomUUID()}.${ext}`;
  // Authorize before the write-ahead mutation, not only inside the command.
  requirePermission(actor, "studio.manage");
  if ((await getActivity(db, input.activityId)) === null) {
    throw new DomainError("NOT_FOUND", "The activity was not found.");
  }
  // Write-ahead intent: a crash between the object write and the commit leaves
  // this row, and the GC removes the unreferenced object after the retention.
  const intentId = `cover-orphan-${randomUUID()}`;
  try {
    await db.transaction().execute(async (trx) => {
      await insertCoverOrphan(trx, {
        id: intentId,
        activityId: input.activityId,
        storageKey,
        replacedAt: deps.now(),
      });
    });
  } catch (error) {
    if ((error as { readonly code?: string }).code === "23503") {
      throw new DomainError("NOT_FOUND", "The activity was not found.");
    }
    throw error;
  }
  let writtenKey: string | null = null;
  try {
    const outcome = await executeCommand(db, {
      commandId: input.commandId,
      activityId: input.activityId,
      capability: "engine",
      commandType: "activity.cover.update",
      actor,
      payload: { contentType: input.contentType, byteLength: input.byteLength },
    }, async (trx) => {
      requirePermission(actor, "studio.manage");
      const activity = await getActivityForUpdate(trx, input.activityId);
      if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
      if (activity.status === "archived") {
        throw new DomainError("ACTIVITY_ARCHIVED", "An archived activity cannot change its cover.");
      }
      // getActivityForUpdate serializes cover changes, so this read is the
      // authoritative previous object at the moment of replacement.
      const previous = await findActivityCover(trx, input.activityId);
      const stats = await storage.putFile(storageKey, input.tempPath);
      writtenKey = storageKey;
      if (stats.size !== input.byteLength) {
        await storage.remove(storageKey).catch(() => undefined);
        throw new DomainError("INVALID_INPUT", "The cover size changed while it was uploaded.");
      }
      const saved = await upsertActivityCover(trx, {
        activityId: input.activityId,
        storageKey,
        contentType: input.contentType,
        byteLength: stats.size,
        updatedBy: actor.actorId,
        updatedAt: deps.now(),
      });
      if (previous !== null && previous.storageKey !== storageKey) {
        await insertCoverOrphan(trx, {
          id: `cover-orphan-${randomUUID()}`,
          activityId: input.activityId,
          storageKey: previous.storageKey,
          replacedAt: deps.now(),
        });
      }
      return { body: saved, status: 201 };
    });
    await deleteCoverOrphan(db, intentId).catch(() => undefined);
    return outcome;
  } catch (error) {
    // The cover bytes are written before the transaction commits. If the
    // receipt/audit write or the commit fails, the row rolls back but the
    // object does not; remove it unless the committed row already points at it.
    // Keep the intent whenever that cannot be proven, so the GC retries
    // instead of losing the only record of the object.
    let keepIntent = false;
    if (writtenKey !== null) {
      const current = await findActivityCover(db, input.activityId).catch(() => undefined);
      if (current === undefined) {
        keepIntent = true;
      } else if (current?.storageKey !== writtenKey) {
        try {
          await storage.remove(writtenKey);
        } catch {
          keepIntent = true;
        }
      }
    }
    if (!keepIntent) await deleteCoverOrphan(db, intentId).catch(() => undefined);
    throw error;
  }
}

export async function readPublicEventCover(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  publicCode: string,
): Promise<{ readonly cover: StoredActivityCover; readonly stream: Readable } | null> {
  const storage = deps.materialStorage;
  if (storage === undefined) return null;
  const activity = await getActivityByPublicCode(db, publicCode);
  if (activity === null || (activity.status !== "active" && activity.status !== "closed")) return null;
  const cover = await findActivityCover(db, activity.id);
  if (cover === null) return null;
  const { stream } = await storage.readStream(cover.storageKey);
  return { cover, stream };
}

export function publicCoverUrl(publicCode: string, revision: number): string {
  return `/api/public/events/${encodeURIComponent(publicCode)}/cover?v=${revision}`;
}

export interface CoverOrphanSweepResult {
  readonly removed: number;
  readonly failed: number;
}

/**
 * Deletes cover objects that were replaced at least `retentionMs` ago. The
 * delay keeps in-flight readers (which already resolved the old database row)
 * from losing their object; a failed delete stays queued for the next pass.
 */
export async function sweepCoverOrphans(
  db: Kysely<Database>,
  storage: MaterialStorage,
  options: { readonly retentionMs?: number; readonly limit?: number; readonly now?: Date } = {},
): Promise<CoverOrphanSweepResult> {
  const retentionMs = Math.max(options.retentionMs ?? 60 * 60_000, 0);
  const dueBefore = new Date((options.now ?? new Date()).getTime() - retentionMs);
  const rows = await listCoverOrphansDue(
    db,
    dueBefore,
    Math.min(Math.max(options.limit ?? 100, 1), 500),
  );
  let removed = 0;
  let failed = 0;
  for (const row of rows) {
    // A write-ahead intent row can outlive a successful upload. Never delete
    // an object the current cover still references; just retire the row.
    const current = await findActivityCover(db, row.activityId).catch(() => undefined);
    if (current === undefined) {
      failed += 1;
      continue;
    }
    if (current?.storageKey === row.storageKey) {
      await deleteCoverOrphan(db, row.id).catch(() => undefined);
      continue;
    }
    try {
      await storage.remove(row.storageKey);
      await deleteCoverOrphan(db, row.id);
      removed += 1;
    } catch (error) {
      await recordCoverOrphanFailure(
        db,
        row.id,
        error instanceof Error ? error.message : String(error),
      );
      failed += 1;
    }
  }
  return { removed, failed };
}
