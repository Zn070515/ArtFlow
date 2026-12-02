import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Replaced cover objects are queued instead of deleted in the same request.
 * A delayed sweep removes them after in-flight readers have long finished, and
 * a failed delete stays queued for the next pass.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await db.schema
      .createTable("activity_cover_orphan")
      .addColumn("id", "varchar(100)", (column) => column.primaryKey())
      .addColumn("activity_id", "varchar(100)", (column) =>
        column.notNull().references("activity.id").onDelete("cascade"))
      .addColumn("storage_key", "text", (column) => column.notNull())
      .addColumn("replaced_at", "timestamptz", (column) => column.notNull())
      .addColumn("attempts", "integer", (column) => column.notNull().defaultTo(0))
      .addColumn("last_error", "text")
      .execute();
    await sql`
      create index activity_cover_orphan_due_idx
      on activity_cover_orphan(replaced_at)
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists activity_cover_orphan_due_idx`.execute(db);
    await db.schema.dropTable("activity_cover_orphan").ifExists().execute();
  },
};
