import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Expand step for hashing session tokens. The raw `token` column stays for
 * old pods during a RollingUpdate (they still look it up); the new code reads
 * `token_digest` first and falls back to the raw column for rows written by an
 * old pod. A later contract migration can drop `token` only after every pod
 * runs this code — running it here would break rolling upgrades and rollbacks.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`alter table local_session add column token_digest varchar(64)`.execute(db);
    await sql`
      update local_session
         set token_digest = encode(sha256(convert_to(token, 'UTF8')), 'hex')
       where token_digest is null
    `.execute(db);
    await sql`
      create unique index local_session_token_digest_uq
      on local_session(token_digest)
      where token_digest is not null
    `.execute(db);
  },
  async down(db: Kysely<Database>): Promise<void> {
    await sql`drop index if exists local_session_token_digest_uq`.execute(db);
    await sql`alter table local_session drop column if exists token_digest`.execute(db);
  },
};
