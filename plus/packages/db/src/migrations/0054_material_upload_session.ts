import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Staging state for resumable material uploads. The session only tracks bytes
 * written to a temporary file; the material itself becomes current through the
 * existing `materials.content.attach` command.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await db.schema
      .createTable("material_upload_session")
      .addColumn("id", "varchar(100)", (column) => column.primaryKey())
      .addColumn("material_id", "varchar(100)", (column) =>
        column.notNull().references("material.id").onDelete("cascade"),
      )
      .addColumn("activity_id", "varchar(100)", (column) =>
        column.notNull().references("activity.id").onDelete("cascade"),
      )
      .addColumn("actor_id", "varchar(100)", (column) => column.notNull())
      .addColumn("expected_bytes", "integer", (column) => column.notNull())
      .addColumn("received_bytes", "integer", (column) => column.notNull().defaultTo(0))
      .addColumn("temp_path", "text", (column) => column.notNull())
      .addColumn("status", "varchar(20)", (column) => column.notNull().defaultTo("receiving"))
      .addColumn("last_error", "text")
      .addColumn("expires_at", "timestamptz", (column) => column.notNull())
      .addColumn("created_at", "timestamptz", (column) => column.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (column) => column.notNull().defaultTo(sql`now()`))
      .addCheckConstraint(
        "material_upload_session_status_check",
        sql`status in ('receiving', 'finalizing', 'completed', 'failed', 'expired')`,
      )
      .addCheckConstraint(
        "material_upload_session_size_check",
        sql`expected_bytes > 0 and expected_bytes <= 838860800
            and received_bytes >= 0 and received_bytes <= expected_bytes`,
      )
      .execute();

    await sql`
      create unique index material_upload_session_active_idx
        on material_upload_session(material_id)
       where status in ('receiving', 'finalizing')
    `.execute(db);
    await sql`
      create index material_upload_session_expiry_idx
        on material_upload_session(expires_at)
       where status in ('receiving', 'finalizing')
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await db.schema.dropTable("material_upload_session").ifExists().execute();
  },
};
