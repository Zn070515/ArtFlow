import { randomUUID } from "node:crypto";

import {
  appendEvent,
  closeDb,
  createDb,
  getNotificationCursorState,
  insertLocalAccount,
  insertRegistration,
  migrate,
} from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import { hashPassword } from "../src/auth-service.js";
import { enqueueEmailNotifications } from "../src/email-notification-service.js";
import { Client } from "pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_email_first_enable_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;

describe.skipIf(!connectionString)("email notifications first enable", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS = "1";
    process.env.ARTFLOW_PLUS_APP_BASE_URL = "https://artflow.example";
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
    const activityId = "act-first-enable";
    await db.insertInto("activity").values({
      id: activityId,
      public_code: "FIRST-1",
      title: "首次启用活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    await insertLocalAccount(db, {
      username: "first-participant",
      passwordDigest: hashPassword("first-participant-123"),
      email: "first@example.com",
      actor: {
        actorId: "participant:first",
        actorType: "user",
        roles: ["participant"],
        permissions: [],
      },
      active: true,
    });
    await insertRegistration(db, {
      id: "reg-first",
      activityId,
      participantId: "participant:first",
      questionnaireVersion: "v1",
      questionnaireHash: "hash",
      status: "approved",
      answers: {},
      supplementKeys: [],
      revision: 1,
    });
  });

  afterAll(async () => {
    if (!connectionString) return;
    delete process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS;
    delete process.env.ARTFLOW_PLUS_APP_BASE_URL;
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });

  it("persists a zero cursor on an empty outbox and delivers the first event", async () => {
    const first = await enqueueEmailNotifications(db);
    expect(first.enqueued).toBe(0);
    expect(await getNotificationCursorState(db, "email")).not.toBeNull();

    await appendEvent(db, {
      eventId: randomUUID(),
      type: "ScheduleReleased",
      occurredAt: new Date().toISOString(),
      activityId: "act-first-enable",
      aggregateType: "registration",
      aggregateId: "aggregate",
      capability: "registration",
      revision: 1,
      payload: {},
    });

    const second = await enqueueEmailNotifications(db, { settleMs: 0 });
    expect(second.enqueued).toBe(1);
  });
});
