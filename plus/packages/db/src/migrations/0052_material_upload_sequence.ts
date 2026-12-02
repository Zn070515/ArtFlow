import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Wall-clock timestamps collide at millisecond precision. A monotonic upload
 * sequence gives "which staging row is newer" a stable answer for the
 * late-attach guard.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`alter table material add column upload_seq bigserial`.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`alter table material drop column if exists upload_seq`.execute(db);
  },
};
