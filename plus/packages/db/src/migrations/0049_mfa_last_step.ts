import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * A TOTP code is valid for a small window; without a last-used step the same
 * code can be replayed. Store the highest accepted step (not the code).
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`alter table local_account add column mfa_last_step integer`.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`alter table local_account drop column if exists mfa_last_step`.execute(db);
  },
};
