import { sql, type Kysely } from "kysely";

import { MIGRATION_NAMES } from "./migrations.js";
import type { Database } from "./types.js";

/**
 * Readiness is stronger than liveness: the process is only ready when the
 * required dependency (PostgreSQL) answers and every migration this binary
 * ships is applied. A fixed early-migration list would report ready on a
 * restored or drifted database that is missing current tables.
 */
export async function checkReady(db: Kysely<Database>): Promise<void> {
  await sql`select 1`.execute(db);
  const result = await sql<{ name: string }>`
    select name from kysely_migration
  `.execute(db);
  const applied = new Set(result.rows.map((row) => row.name));
  const missing = MIGRATION_NAMES.filter((name) => !applied.has(name));
  if (missing.length > 0) {
    throw new Error(`Required migrations are not applied: ${missing.join(", ")}`);
  }
}
