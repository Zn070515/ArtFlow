import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * A forward id cursor can pass an event that was allocated earlier but
 * committed later. A second, deliberately lagging cursor re-reads the same
 * outbox in committed timestamp order; delivery inserts are idempotent, so
 * replay is safe. Existing cursors start from their last update time.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      alter table notification_cursor
        add column reconciled_through timestamptz,
        add column reconciled_outbox_id integer not null default 0
    `.execute(db);
    await sql`
      update notification_cursor
         set reconciled_through = updated_at
       where reconciled_through is null
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`
      alter table notification_cursor
        drop column if exists reconciled_outbox_id,
        drop column if exists reconciled_through
    `.execute(db);
  },
};
