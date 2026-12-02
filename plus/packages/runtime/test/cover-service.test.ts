import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  closeDb,
  createDb,
  findActivityCover,
  migrate,
} from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import type { ActorContext } from "@artflow-plus/domain";
import { Client } from "pg";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { saveActivityCover, sweepCoverOrphans } from "../src/index.js";
import type { RuntimeDeps } from "../src/index.js";
import { createLocalMaterialStorage } from "../src/material-storage.js";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_cover_service_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;
let root: string;
let tick = 0;

const staff: ActorContext = {
  actorId: "cover-staff",
  actorType: "user",
  roles: ["staff"],
  permissions: ["studio.manage"],
};

function deps(storage: ReturnType<typeof createLocalMaterialStorage>): RuntimeDeps {
  return {
    actor: staff,
    now: () => new Date(Date.UTC(2026, 11, 2, 12, 0, tick++)).toISOString(),
    newEventId: () => `cover-${randomUUID()}`,
    materialStorage: storage,
  };
}

async function pngFile(name: string): Promise<string> {
  const path = join(root, name);
  const bytes = Buffer.alloc(12);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  await writeFile(path, bytes);
  return path;
}

describe.skipIf(!connectionString)("activity cover storage", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
    root = await mkdtemp(join(tmpdir(), "artflow-cover-"));
  });

  afterAll(async () => {
    if (!connectionString) return;
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
    await rm(root, { recursive: true, force: true });
  });

  it("queues a replaced cover and reclaims it after the retention window", async () => {
    const activityId = `act-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: activityId,
      title: "封面测试活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const storage = createLocalMaterialStorage({ root });

    await saveActivityCover(db, deps(storage), {
      commandId: "cover-first",
      activityId,
      contentType: "image/png",
      tempPath: await pngFile("first.png"),
      byteLength: 12,
    });
    const firstKey = (await findActivityCover(db, activityId))?.storageKey;
    expect(firstKey).toBeDefined();
    expect(await db.selectFrom("activity_cover_orphan").selectAll()
      .where("activity_id", "=", activityId).execute()).toHaveLength(0);

    await saveActivityCover(db, deps(storage), {
      commandId: "cover-second",
      activityId,
      contentType: "image/png",
      tempPath: await pngFile("second.png"),
      byteLength: 12,
    });
    const secondKey = (await findActivityCover(db, activityId))?.storageKey;
    expect(secondKey).not.toBe(firstKey);
    const queued = await db.selectFrom("activity_cover_orphan").selectAll()
      .where("activity_id", "=", activityId).execute();
    expect(queued).toMatchObject([{ storage_key: firstKey }]);
    await expect(storage.stat(firstKey ?? "")).resolves.toMatchObject({ size: 12 });

    const swept = await sweepCoverOrphans(db, storage, {
      retentionMs: 60_000,
      now: new Date("2030-01-01T00:00:00Z"),
    });
    expect(swept).toEqual({ removed: 1, failed: 0 });
    await expect(storage.stat(firstKey ?? "")).rejects.toBeTruthy();
    await expect(storage.stat(secondKey ?? "")).resolves.toMatchObject({ size: 12 });
    expect(await db.selectFrom("activity_cover_orphan").selectAll()
      .where("activity_id", "=", activityId).execute()).toHaveLength(0);
  });

  it("removes the new object when the command fails after the upload", async () => {
    const activityId = `act-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: activityId,
      title: "封面回滚测试活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const storage = createLocalMaterialStorage({ root });
    const written: string[] = [];
    const recording = {
      ...storage,
      putFile: (key: string, sourcePath: string) => {
        written.push(key);
        return storage.putFile(key, sourcePath);
      },
    };
    await sql`
      create or replace function fail_audit_entry() returns trigger
      language plpgsql as $$
      begin
        raise exception 'audit down';
      end;
      $$
    `.execute(db);
    await sql`
      create trigger fail_audit_entry before insert on audit_entry
      for each row execute function fail_audit_entry()
    `.execute(db);
    try {
      await expect(saveActivityCover(db, deps(recording), {
        commandId: "cover-fail-after-upload",
        activityId,
        contentType: "image/png",
        tempPath: await pngFile("fail.png"),
        byteLength: 12,
      })).rejects.toThrow(/audit down/);
    } finally {
      await sql`drop trigger if exists fail_audit_entry on audit_entry`.execute(db);
      await sql`drop function if exists fail_audit_entry()`.execute(db);
    }

    expect(written).toHaveLength(1);
    await expect(storage.stat(written[0] ?? "")).rejects.toBeTruthy();
    expect(await findActivityCover(db, activityId)).toBeNull();
  });

  it("keeps the write-ahead intent when compensating deletion fails", async () => {
    const activityId = `act-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: activityId,
      title: "封面补偿失败活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const storage = createLocalMaterialStorage({ root });
    const written: string[] = [];
    let removals = 0;
    const failing = {
      ...storage,
      putFile: (key: string, sourcePath: string) => {
        written.push(key);
        return storage.putFile(key, sourcePath);
      },
      remove: async () => {
        removals += 1;
        throw new Error("object store down");
      },
    };
    await sql`
      create or replace function fail_audit_entry() returns trigger
      language plpgsql as $$
      begin
        raise exception 'audit down';
      end;
      $$
    `.execute(db);
    await sql`
      create trigger fail_audit_entry before insert on audit_entry
      for each row execute function fail_audit_entry()
    `.execute(db);
    try {
      await expect(saveActivityCover(db, deps(failing), {
        commandId: "cover-compensation-fails",
        activityId,
        contentType: "image/png",
        tempPath: await pngFile("compensation-fails.png"),
        byteLength: 12,
      })).rejects.toThrow(/audit down/);
    } finally {
      await sql`drop trigger if exists fail_audit_entry on audit_entry`.execute(db);
      await sql`drop function if exists fail_audit_entry()`.execute(db);
    }

    expect(removals).toBe(1);
    expect(written).toHaveLength(1);
    // The object could not be deleted, so the only record of it must survive
    // for the next GC pass.
    await expect(storage.stat(written[0] ?? "")).resolves.toBeTruthy();
    const intents = await db.selectFrom("activity_cover_orphan")
      .select("storage_key")
      .where("activity_id", "=", activityId)
      .execute();
    expect(intents.map((intent) => intent.storage_key)).toContain(written[0]);

    // Leave no due intent for the following crash-reclaim test.
    await db.deleteFrom("activity_cover_orphan")
      .where("activity_id", "=", activityId)
      .execute();
    await storage.remove(written[0] ?? "").catch(() => undefined);
  });

  it("reclaims an object left by an upload that crashed before commit", async () => {
    const activityId = `act-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: activityId,
      title: "封面上传崩溃活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const storage = createLocalMaterialStorage({ root });
    const key = `private/${activityId}/cover-crash.png`;
    await storage.put(key, new Uint8Array(12));
    await db.insertInto("activity_cover_orphan").values({
      id: "crash-intent",
      activity_id: activityId,
      storage_key: key,
      replaced_at: new Date("2026-12-01T00:00:00Z"),
      attempts: 0,
    }).execute();

    const swept = await sweepCoverOrphans(db, storage, {
      retentionMs: 0,
      now: new Date("2030-01-01T00:00:00Z"),
    });
    expect(swept).toEqual({ removed: 1, failed: 0 });
    await expect(storage.stat(key)).rejects.toBeTruthy();
    expect(await db.selectFrom("activity_cover_orphan")
      .where("id", "=", "crash-intent").execute()).toHaveLength(0);
  });

  it("keeps a cover that a stale queue row still references", async () => {
    const activityId = `act-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: activityId,
      title: "封面引用保护活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const storage = createLocalMaterialStorage({ root });
    await saveActivityCover(db, deps(storage), {
      commandId: "cover-referenced",
      activityId,
      contentType: "image/png",
      tempPath: await pngFile("referenced.png"),
      byteLength: 12,
    });
    const current = await findActivityCover(db, activityId);
    expect(current).not.toBeNull();
    const key = current?.storageKey ?? "";
    await db.insertInto("activity_cover_orphan").values({
      id: "stale-intent",
      activity_id: activityId,
      storage_key: key,
      replaced_at: new Date("2026-12-01T00:00:00Z"),
      attempts: 0,
    }).execute();

    const swept = await sweepCoverOrphans(db, storage, {
      retentionMs: 0,
      now: new Date("2030-01-01T00:00:00Z"),
    });
    expect(swept).toEqual({ removed: 0, failed: 0 });
    await expect(storage.stat(key)).resolves.toMatchObject({ size: 12 });
    expect(await db.selectFrom("activity_cover_orphan")
      .where("id", "=", "stale-intent").execute()).toHaveLength(0);
  });
});
