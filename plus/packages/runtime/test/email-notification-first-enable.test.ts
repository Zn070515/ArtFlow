import { randomUUID } from "node:crypto";

import {
  advanceNotificationCursor,
  advanceReconciledThrough,
  appendEvent,
  closeDb,
  createDb,
  getNotificationCursorState,
  getNotificationReconcileState,
  getOutboxHead,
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

  it("replays an event that commits after the forward cursor passed it", async () => {
    const base = Date.now();
    const occurredAt = new Date(base).toISOString();
    // Keep this test independent of the previous one when run with a filter.
    const head = await getOutboxHead(db);
    await advanceNotificationCursor(db, "email", head);
    await db.updateTable("notification_cursor").set({
      last_outbox_id: head,
      reconciled_through: new Date(base - 60_000),
      reconciled_outbox_id: 0,
    }).where("channel", "=", "email").execute();
    const eventIdA = randomUUID();
    const holder = new Client({ connectionString });
    await holder.connect();
    try {
      await holder.query(`SET search_path TO "${schema}"`);
      await holder.query("BEGIN");
      await holder.query(
        `INSERT INTO outbox
           (event_id, event_type, occurred_at, activity_id, aggregate_type, aggregate_id, capability, revision, payload, attempts)
         VALUES ($1, 'ScheduleReleased', $2, 'act-first-enable', 'registration', 'aggregate', 'registration', 1, '{}'::jsonb, 0)`,
        [eventIdA, occurredAt],
      );
      const eventIdB = randomUUID();
      await appendEvent(db, {
        eventId: eventIdB,
        type: "ScheduleReleased",
        occurredAt,
        activityId: "act-first-enable",
        aggregateType: "registration",
        aggregateId: "aggregate",
        capability: "registration",
        revision: 1,
        payload: {},
      });

      // The forward pass sees B, not the uncommitted A, and moves past A's id.
      const forward = await enqueueEmailNotifications(db, {
        settleMs: 0,
        reconcileLagMs: 60_000,
        now: new Date(base + 1_000),
      });
      expect(forward.enqueued).toBe(1);
      await holder.query("COMMIT");

      // The reconcile sweep re-reads the same window and inserts A.
      await enqueueEmailNotifications(db, {
        settleMs: 0,
        reconcileLagMs: 0,
        now: new Date(base + 2_000),
      });
      const stored = await db.selectFrom("notification_delivery")
        .select("id")
        .where("event_id", "=", eventIdA)
        .execute();
      expect(stored).toHaveLength(1);
    } finally {
      await holder.end();
    }
  });

  it("never moves the reconcile cursor backwards", async () => {
    await advanceNotificationCursor(db, "email", 0);
    await advanceReconciledThrough(db, "email", "2030-06-01T00:00:00.000Z", 10);
    await advanceReconciledThrough(db, "email", "2030-05-01T00:00:00.000Z", 5);
    const state = await getNotificationReconcileState(db, "email");
    expect(state?.reconciledThrough).toBe("2030-06-01T00:00:00.000Z");
    expect(state?.reconciledOutboxId).toBe(10);
  });
});
