import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

import type { Database } from "../types.js";

/**
 * Session tokens are bearer secrets: a database dump or backup must not let
 * the reader impersonate live sessions. Store SHA-256 digests instead; the
 * raw token only lives in the browser cookie and the request.
 */
export const migration: Migration = {
  async up(db: Kysely<Database>): Promise<void> {
    await sql`
      update local_session
         set token = encode(sha256(convert_to(token, 'UTF8')), 'hex'),
             auth_context = case
               when auth_context is null then null
               else encode(sha256(convert_to(auth_context, 'UTF8')), 'hex')
             end
    `.execute(db);
  },
  async down(): Promise<void> {
    // Hashing is irreversible; a rollback would invalidate every live session
    // and cannot restore the raw cookies.
  },
};
