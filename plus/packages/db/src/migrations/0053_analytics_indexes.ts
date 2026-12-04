import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Analytics and Live read paths aggregate by activity or by performance.
 * The existing indexes lead with round/session, so these lookups fell back to
 * sequential scans. Indexes only; no column or semantic change.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`create index if not exists performance_activity_state_idx on performance(activity_id, state)`.execute(db);
    await sql`create index if not exists score_fact_activity_idx on score_fact(activity_id)`.execute(db);
    await sql`
      create index if not exists score_fact_context_idx
        on score_fact(performance_id, panel_snapshot_id, context_version, mode)
        where current = true
    `.execute(db);
    await sql`create index if not exists ballot_activity_idx on ballot(activity_id)`.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists ballot_activity_idx`.execute(db);
    await sql`drop index if exists score_fact_context_idx`.execute(db);
    await sql`drop index if exists score_fact_activity_idx`.execute(db);
    await sql`drop index if exists performance_activity_state_idx`.execute(db);
  },
};
