import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import type { Readable } from "node:stream";

import type { Database } from "@artflow-plus/db";
import {
  findActivityCover,
  getActivityByPublicCode,
  getActivityForUpdate,
  upsertActivityCover,
  type StoredActivityCover,
} from "@artflow-plus/db";
import { DomainError, requirePermission } from "@artflow-plus/domain";
import type { Kysely } from "kysely";

import { executeCommand, type CommandOutcome } from "./command.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";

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
  return executeCommand(db, {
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
    const storageKey = `private/${input.activityId}/cover-${randomUUID()}.${ext}`;
    const stats = await storage.putFile(storageKey, input.tempPath);
    if (stats.size !== input.byteLength) {
      await storage.remove(storageKey).catch(() => undefined);
      throw new DomainError("INVALID_INPUT", "The cover size changed while it was uploaded.");
    }
    try {
      const saved = await upsertActivityCover(trx, {
        activityId: input.activityId,
        storageKey,
        contentType: input.contentType,
        byteLength: stats.size,
        updatedBy: actor.actorId,
        updatedAt: deps.now(),
      });
      return { body: saved, status: 201 };
    } catch (error) {
      await storage.remove(storageKey).catch(() => undefined);
      throw error;
    }
  });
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
