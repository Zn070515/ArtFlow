import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * An archive zip is written before its package row commits. A process crash
 * between the two leaves a large unreferenced object; this intent row lets the
 * worker reclaim it after a retention window.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await db.schema
      .createTable("archive_orphan")
      .addColumn("id", "varchar(100)", (column) => column.primaryKey())
      // Deliberately no FK: the intent is written on a separate connection
      // while the command transaction holds the activity row lock. An FK would
      // wait for that lock and time out.
      .addColumn("activity_id", "varchar(100)", (column) => column.notNull())
      .addColumn("storage_key", "text", (column) => column.notNull())
      .addColumn("created_at", "timestamptz", (column) => column.notNull())
      .addColumn("attempts", "integer", (column) => column.notNull().defaultTo(0))
      .addColumn("last_error", "text")
      .execute();
    await sql`
      create index archive_orphan_due_idx
      on archive_orphan(created_at)
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists archive_orphan_due_idx`.execute(db);
    await db.schema.dropTable("archive_orphan").ifExists().execute();
  },
};
