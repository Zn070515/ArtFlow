import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * A podium candidate is built from concrete ranking snapshots. Recording which
 * snapshot produced each source round lets confirmation reject a candidate
 * that was built before a round was re-resolved, even when the new snapshot
 * carries the same score version.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      alter table podium_candidate
        add column source_rankings jsonb not null default '[]'::jsonb
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`alter table podium_candidate drop column if exists source_rankings`.execute(db);
  },
};
