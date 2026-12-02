import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * The notification reconcile sweep reads outbox in (occurred_at, id) order and
 * the material GC scans old staging rows; both otherwise grow into full scans.
 * Outbox timestamps are normalized to milliseconds so the ISO cursor and the
 * stored value compare exactly instead of re-reading a microsecond boundary.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      update outbox
         set occurred_at = date_trunc('milliseconds', occurred_at)
       where occurred_at <> date_trunc('milliseconds', occurred_at)
    `.execute(db);
    await sql`
      create index outbox_occurred_at_id_idx
      on outbox(occurred_at, id)
    `.execute(db);
    await sql`
      create index material_staging_due_idx
      on material(created_at)
      where current = false and content_ready = false
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists material_staging_due_idx`.execute(db);
    await sql`drop index if exists outbox_occurred_at_id_idx`.execute(db);
  },
};
