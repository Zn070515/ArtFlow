import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * A weighted ranking folds in upstream rounds and vote sessions. Recording the
 * exact upstream revisions lets advancement, tie decisions, and podium
 * recomputation prove that no upstream input moved after the ranking was built.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      alter table ranking_snapshot
        add column dependencies jsonb not null default '[]'::jsonb
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`alter table ranking_snapshot drop column if exists dependencies`.execute(db);
  },
};
