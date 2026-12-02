import type { Kysely, Selectable } from "kysely";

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
