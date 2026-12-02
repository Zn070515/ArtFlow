import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`alter table advancement_decision drop constraint if exists advancement_decision_status_check`.execute(db);
    await sql`
      alter table advancement_decision
        add constraint advancement_decision_status_check
        check (status in ('auto', 'needs_review', 'finalized', 'manual'))
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`alter table advancement_decision drop constraint if exists advancement_decision_status_check`.execute(db);
    await sql`
      alter table advancement_decision
        add constraint advancement_decision_status_check
        check (status in ('auto', 'needs_review', 'finalized'))
    `.execute(db);
  },
};
