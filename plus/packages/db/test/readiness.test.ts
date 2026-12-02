import { Client } from "pg";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDb, createDb, MIGRATION_NAMES, migrate, checkReady } from "../src/index.js";
import type { Database } from "../src/index.js";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_readiness_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;

describe.skipIf(!connectionString)("readiness", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
  });

  afterAll(async () => {
    if (!connectionString) return;
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });

  it("requires every migration shipped by this binary", async () => {
    await expect(checkReady(db)).resolves.toBeUndefined();

    const latest = MIGRATION_NAMES[MIGRATION_NAMES.length - 1];
    expect(latest).toBeDefined();
    await sql`delete from kysely_migration where name = ${latest ?? ""}`.execute(db);

    await expect(checkReady(db)).rejects.toThrow(latest ?? "");
  });
});
