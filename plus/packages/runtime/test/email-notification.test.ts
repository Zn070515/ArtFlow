import { randomUUID } from "node:crypto";

import {
  advanceNotificationCursor,
  appendEvent,
  closeDb,
  createDb,
  getNotificationCursor,
  insertLocalAccount,
  insertNotificationDeliveries,
  insertRegistration,
  migrate,
} from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import { hashPassword } from "../src/auth-service.js";
import {
  deliverPendingEmailNotifications,
  enqueueEmailNotifications,
} from "../src/email-notification-service.js";
import type { NotificationMessage } from "../src/mail-service.js";
import { Client } from "pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_email_notification_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;
const delivered: NotificationMessage[] = [];

const mailer = {
  async sendPasswordReset() {},
  async sendNotification(message: NotificationMessage) {
    delivered.push(message);
  },
};

async function seed(activityId: string, suffix: string, email?: string): Promise<string> {
  await insertLocalAccount(db, {
    username: `participant-${suffix}`,
    passwordDigest: hashPassword(`password-${suffix}-123`),
    ...(email === undefined ? {} : { email }),
    actor: {
      actorId: `participant:${suffix}`,
      actorType: "user",
      roles: ["participant"],
      permissions: [],
    },
    active: true,
  });
  const registrationId = `reg-${suffix}`;
  await insertRegistration(db, {
    id: registrationId,
    activityId,
    participantId: `participant:${suffix}`,
    questionnaireVersion: "v1",
    questionnaireHash: "hash",
    status: "approved",
    answers: {},
    supplementKeys: [],
    revision: 1,
  });
  return registrationId;
}

async function emit(
  activityId: string,
  type: string,
  payload: unknown,
  occurredAt = new Date().toISOString(),
): Promise<string> {
  const eventId = randomUUID();
  await appendEvent(db, {
    eventId,
    type,
    occurredAt,
    activityId,
    aggregateType: "registration",
    aggregateId: "aggregate",
    capability: "registration",
    revision: 1,
    payload,
  });
  return eventId;
}

describe.skipIf(!connectionString)("email notifications", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS = "1";
    process.env.ARTFLOW_PLUS_APP_BASE_URL = "https://artflow.example";
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
    const activityId = "act-email";
    await db.insertInto("activity").values({
      id: activityId,
      public_code: "EMAIL-1",
      title: "邮件测试活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const withEmail = await seed(activityId, "with-email", "person@example.com");
    await seed(activityId, "no-email");
    await emit(activityId, "RegistrationSubmitted", { registrationId: withEmail });
    await emit(activityId, "RegistrationReviewed", { registrationId: withEmail, status: "approved", note: "欢迎" });
    await emit(activityId, "ScheduleReleased", {});
    // Mark the channel initialized at 0 so the test can replay its own events.
    await advanceNotificationCursor(db, "email", 0);
  });

  afterAll(async () => {
    if (!connectionString) return;
    delete process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS;
    delete process.env.ARTFLOW_PLUS_APP_BASE_URL;
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });

  it("enqueues one delivery per event/recipient and skips accounts without email", async () => {
    delivered.length = 0;
    const first = await enqueueEmailNotifications(db, { settleMs: 0 });
    expect(first.enqueued).toBe(3);
    const second = await enqueueEmailNotifications(db, { settleMs: 0 });
    expect(second.enqueued).toBe(0);
    const result = await deliverPendingEmailNotifications(db, mailer);
    expect(result).toEqual({ sent: 3, failed: 0 });
    expect(delivered).toHaveLength(3);
    expect(delivered.every((message) => message.to === "person@example.com")).toBe(true);
    expect(delivered.map((message) => message.subject)).toEqual(expect.arrayContaining([
      "已收到你的报名：邮件测试活动",
      "报名审核结果：邮件测试活动",
      "节目单已发布：邮件测试活动",
    ]));
    expect(delivered[0]?.text).toContain("https://artflow.example".slice(0, 8));
  });

  it("does nothing when the feature flag is off", async () => {
    process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS = "0";
    expect((await enqueueEmailNotifications(db, { settleMs: 0 })).enqueued).toBe(0);
    process.env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS = "1";
  });

  it("claims each pending delivery once across concurrent workers", async () => {
    await insertNotificationDeliveries(db, [
      {
        id: "dup-1",
        eventId: "dup-event-1",
        channel: "email",
        recipient: "person@example.com",
        kind: "schedule_released",
        subject: "subject-1",
        body: "body",
        link: "link",
      },
      {
        id: "dup-2",
        eventId: "dup-event-2",
        channel: "email",
        recipient: "person@example.com",
        kind: "schedule_released",
        subject: "subject-2",
        body: "body",
        link: "link",
      },
    ]);
    delivered.length = 0;
    let sends = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blockingMailer = {
      async sendPasswordReset() {},
      async sendNotification(message: NotificationMessage) {
        sends += 1;
        if (sends === 1) await gate;
        delivered.push(message);
      },
    };

    const first = deliverPendingEmailNotifications(db, blockingMailer, { limit: 10 });
    while (sends < 1) await new Promise((resolve) => setImmediate(resolve));
    const second = await deliverPendingEmailNotifications(db, blockingMailer, { limit: 10 });
    release();
    await first;

    expect(second).toEqual({ sent: 0, failed: 0 });
    expect(delivered).toHaveLength(2);
  });

  it("does not advance past an event whose transaction has not committed", async () => {
    const base = Date.now() - 5 * 60_000;
    const occurredAt = new Date(base).toISOString();
    const eventIdA = randomUUID();
    const eventIdB = await emit("act-email", "ScheduleReleased", {}, occurredAt);
    const holder = new Client({ connectionString });
    await holder.connect();
    try {
      await holder.query(`SET search_path TO "${schema}"`);
      await holder.query("BEGIN");
      await holder.query(
        `INSERT INTO outbox
           (event_id, event_type, occurred_at, activity_id, aggregate_type, aggregate_id, capability, revision, payload, attempts)
         VALUES ($1, 'ScheduleReleased', $2, 'act-email', 'registration', 'aggregate', 'registration', 1, '{}'::jsonb, 0)`,
        [eventIdA, occurredAt],
      );

      const beforeSettle = await enqueueEmailNotifications(db, {
        settleMs: 60_000,
        now: new Date(base + 30_000),
      });
      expect(beforeSettle.enqueued).toBe(0);

      await holder.query("COMMIT");
      const afterCommit = await enqueueEmailNotifications(db, {
        settleMs: 60_000,
        now: new Date(base + 61_000),
      });
      expect(afterCommit.enqueued).toBe(2);
      const rows = await db.selectFrom("notification_delivery")
        .select(["event_id"])
        .where("event_id", "in", [eventIdA, eventIdB])
        .execute();
      expect(rows.map((row) => row.event_id).sort()).toEqual([eventIdA, eventIdB].sort());
    } finally {
      await holder.end();
    }
  });

  it("enqueues every approved recipient instead of silently capping at 500", async () => {
    const activityId = "act-bulk";
    await db.insertInto("activity").values({
      id: activityId,
      public_code: "BULK-1",
      title: "大型活动",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify([]),
      active_definition_version: 1,
    }).execute();
    const participants = Array.from({ length: 501 }, (_, index) => `bulk-${index}`);
    await db.insertInto("local_account").values(participants.map((suffix) => ({
      username: `bulk-user-${suffix}`,
      password_digest: "digest",
      actor_id: `participant:${suffix}`,
      actor_type: "user",
      roles: JSON.stringify(["participant"]),
      permissions: JSON.stringify([]),
      active: true,
      email: `${suffix}@example.com`,
      mfa_enabled: false,
      created_at: new Date(),
    }))).execute();
    await db.insertInto("registration").values(participants.map((suffix) => ({
      id: `bulk-reg-${suffix}`,
      activity_id: activityId,
      participant_id: `participant:${suffix}`,
      questionnaire_version: "v1",
      questionnaire_hash: "hash",
      status: "approved",
      answers: JSON.stringify({}),
      revision: 1,
      review_note: "",
      reviewed_by: "staff",
      created_at: new Date(),
      updated_at: new Date(),
    }))).execute();
    const eventId = await emit(activityId, "ScheduleReleased", {});

    const result = await enqueueEmailNotifications(db, { settleMs: 0 });
    expect(result.enqueued).toBe(501);
    const stored = await db.selectFrom("notification_delivery")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("event_id", "=", eventId)
      .executeTakeFirstOrThrow();
    expect(Number(stored.count)).toBe(501);
  });

  // Runs last: it moves the cursor far ahead of the real outbox head.
  it("never moves the notification cursor backwards", async () => {
    await advanceNotificationCursor(db, "email", 100);
    await advanceNotificationCursor(db, "email", 50);
    expect(await getNotificationCursor(db, "email")).toBe(100);
  });
});
