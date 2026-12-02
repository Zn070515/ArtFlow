import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await db.schema
      .createTable("activity_cover")
      .addColumn("activity_id", "varchar(100)", (column) =>
        column.primaryKey().references("activity.id").onDelete("cascade"),
      )
      .addColumn("storage_key", "text", (column) => column.notNull())
      .addColumn("content_type", "varchar(100)", (column) => column.notNull())
      .addColumn("byte_length", "integer", (column) => column.notNull())
      .addColumn("revision", "integer", (column) => column.notNull().defaultTo(1))
      .addColumn("updated_by", "varchar(100)", (column) => column.notNull().defaultTo(""))
      .addColumn("updated_at", "timestamptz", (column) => column.notNull().defaultTo(sql`now()`))
      .execute();
  },
  async down(db: Kysely<Database>): Promise<void> {
    await db.schema.dropTable("activity_cover").ifExists().execute();
  },
};
