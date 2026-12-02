import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * A delivery is claimed with a short lease before the mailer sees it. Two
 * worker replicas can then never send the same row concurrently, and a lease
 * left behind by a crashed worker becomes claimable again.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      alter table notification_delivery
        add column claim_token varchar(64),
        add column claimed_at timestamptz
    `.execute(db);
    await sql`
      create index notification_delivery_claim_idx
      on notification_delivery(status, claimed_at, created_at)
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists notification_delivery_claim_idx`.execute(db);
    await sql`
      alter table notification_delivery
        drop column if exists claimed_at,
        drop column if exists claim_token
    `.execute(db);
  },
};
