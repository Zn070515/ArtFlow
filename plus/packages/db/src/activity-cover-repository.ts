import { sql, type Kysely, type Selectable } from "kysely";

import type { ActivityCoverRow, Database } from "./types.js";

export interface StoredActivityCover {
  readonly activityId: string;
  readonly storageKey: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly revision: number;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function cover(row: Selectable<ActivityCoverRow>): StoredActivityCover {
  return {
    activityId: row.activity_id,
    storageKey: row.storage_key,
    contentType: row.content_type,
    byteLength: row.byte_length,
    revision: row.revision,
    updatedBy: row.updated_by,
    updatedAt: iso(row.updated_at),
  };
}

export async function findActivityCover(
  db: Kysely<Database>,
  activityId: string,
): Promise<StoredActivityCover | null> {
  const row = await db
    .selectFrom("activity_cover")
    .selectAll()
    .where("activity_id", "=", activityId)
    .executeTakeFirst();
  return row === undefined ? null : cover(row);
}

export interface CoverOrphan {
  readonly id: string;
  readonly activityId: string;
  readonly storageKey: string;
  readonly replacedAt: string;
}

export async function insertCoverOrphan(
  trx: Kysely<Database>,
  input: CoverOrphan,
): Promise<void> {
  await trx.insertInto("activity_cover_orphan").values({
    id: input.id,
    activity_id: input.activityId,
    storage_key: input.storageKey,
    replaced_at: new Date(input.replacedAt),
  }).execute();
}

export async function listCoverOrphansDue(
  db: Kysely<Database>,
  dueBefore: Date,
  limit: number,
): Promise<readonly CoverOrphan[]> {
  const rows = await db.selectFrom("activity_cover_orphan").selectAll()
    .where("replaced_at", "<=", dueBefore)
    // A key that keeps failing moves behind fresh work instead of occupying
    // the whole batch on every pass.
    .orderBy("attempts", "asc")
    .orderBy("replaced_at", "asc")
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    activityId: row.activity_id,
    storageKey: row.storage_key,
    replacedAt: iso(row.replaced_at),
  }));
}

export async function deleteCoverOrphan(db: Kysely<Database>, id: string): Promise<void> {
  await db.deleteFrom("activity_cover_orphan").where("id", "=", id).execute();
}

export async function recordCoverOrphanFailure(
  db: Kysely<Database>,
  id: string,
  error: string,
): Promise<void> {
  await db.updateTable("activity_cover_orphan").set({
    attempts: sql`attempts + 1`,
    last_error: error.slice(0, 1000),
  }).where("id", "=", id).execute();
}

export async function upsertActivityCover(
  trx: Kysely<Database>,
  input: Omit<StoredActivityCover, "revision">,
): Promise<StoredActivityCover> {
  const existing = await trx
    .selectFrom("activity_cover")
    .select(["revision"])
    .where("activity_id", "=", input.activityId)
    .forUpdate()
    .executeTakeFirst();
  if (existing === undefined) {
    const row = await trx
      .insertInto("activity_cover")
      .values({
        activity_id: input.activityId,
        storage_key: input.storageKey,
        content_type: input.contentType,
        byte_length: input.byteLength,
        revision: 1,
        updated_by: input.updatedBy,
        updated_at: new Date(input.updatedAt),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return cover(row);
  }
  const row = await trx
    .updateTable("activity_cover")
    .set({
      storage_key: input.storageKey,
      content_type: input.contentType,
      byte_length: input.byteLength,
      revision: existing.revision + 1,
      updated_by: input.updatedBy,
      updated_at: new Date(input.updatedAt),
    })
    .where("activity_id", "=", input.activityId)
    .returningAll()
    .executeTakeFirstOrThrow();
  return cover(row);
}
