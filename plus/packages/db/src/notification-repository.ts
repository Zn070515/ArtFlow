import { sql, type Kysely, type SqlBool } from "kysely";

import type { Database } from "./types.js";

export interface OutboxNotificationEvent {
  readonly id: number;
  readonly eventId: string;
  readonly type: string;
  readonly activityId: string;
  readonly occurredAt: string;
  readonly mode?: string;
  readonly payload: unknown;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

interface OutboxFeedRow {
  readonly id: number | string;
  readonly event_id: string;
  readonly event_type: string;
  readonly activity_id: string | null;
  readonly occurred_at: Date | string;
  readonly mode: string | null;
  readonly payload: unknown;
}

function outboxEvent(row: OutboxFeedRow): OutboxNotificationEvent {
  return {
    id: Number(row.id),
    eventId: row.event_id,
    type: row.event_type,
    activityId: row.activity_id ?? "",
    occurredAt: row.occurred_at instanceof Date ? row.occurred_at.toISOString() : row.occurred_at,
    ...(row.mode === null ? {} : { mode: row.mode }),
    payload: parseJson(row.payload),
  };
}

/** Cross-activity event feed for the email notifier; projections use their own feeds. */
export async function readOutboxAfter(
  db: Kysely<Database>,
  afterId: number,
  limit: number,
): Promise<readonly OutboxNotificationEvent[]> {
  const rows = await db
    .selectFrom("outbox")
    .select(["id", "event_id", "event_type", "activity_id", "occurred_at", "mode", "payload"])
    .where(sql<SqlBool>`id > ${afterId}`)
    .orderBy("id", "asc")
    .limit(limit)
    .execute();
  return rows.map(outboxEvent);
}

/**
 * Reorder-safe backstop: read the outbox in committed timestamp order, behind
 * a lag, using a (occurred_at, id) cursor. Delivery inserts are idempotent, so
 * an event the forward id cursor already passed is simply replayed.
 */
export async function readOutboxForReconcile(
  db: Kysely<Database>,
  afterAt: string,
  afterId: number,
  beforeAt: string,
  limit: number,
): Promise<readonly OutboxNotificationEvent[]> {
  const result = await sql<OutboxFeedRow>`
    select id, event_id, event_type, activity_id, occurred_at, mode, payload
      from outbox
     where (occurred_at > ${afterAt} or (occurred_at = ${afterAt} and id > ${afterId}))
       and occurred_at <= ${beforeAt}
     order by occurred_at asc, id asc
     limit ${limit}
  `.execute(db);
  return result.rows.map(outboxEvent);
}

export async function getOutboxHead(db: Kysely<Database>): Promise<number> {
  const row = await db
    .selectFrom("outbox")
    .select(({ fn }) => fn.max<number>("id").as("head"))
    .executeTakeFirst();
  return Number(row?.head ?? 0);
}

export async function getNotificationCursor(
  db: Kysely<Database>,
  channel: string,
): Promise<number> {
  const row = await db
    .selectFrom("notification_cursor")
    .select("last_outbox_id")
    .where("channel", "=", channel)
    .executeTakeFirst();
  return row === undefined ? 0 : Number(row.last_outbox_id);
}

/** Null means the channel has never been initialized; do not replay history. */
export async function getNotificationCursorState(
  db: Kysely<Database>,
  channel: string,
): Promise<{ readonly lastOutboxId: number } | null> {
  const row = await db
    .selectFrom("notification_cursor")
    .select("last_outbox_id")
    .where("channel", "=", channel)
    .executeTakeFirst();
  return row === undefined ? null : { lastOutboxId: Number(row.last_outbox_id) };
}

export async function advanceNotificationCursor(
  db: Kysely<Database>,
  channel: string,
  lastOutboxId: number,
): Promise<void> {
  await db
    .insertInto("notification_cursor")
    .values({
      channel,
      last_outbox_id: lastOutboxId,
      // First enable starts the reconcile sweep "now", not at the beginning of
      // history; later advances leave these columns to the reconcile pass.
      reconciled_through: new Date(),
      reconciled_outbox_id: 0,
      updated_at: new Date(),
    })
    .onConflict((conflict) => conflict.column("channel").doUpdateSet({
      // Two worker replicas can finish passes out of order. A plain overwrite
      // would move the cursor backwards and re-scan already-handled events.
      last_outbox_id: sql<number>`greatest(notification_cursor.last_outbox_id, excluded.last_outbox_id)`,
      updated_at: new Date(),
    }))
    .execute();
}

export interface NotificationReconcileState {
  readonly reconciledThrough: string;
  readonly reconciledOutboxId: number;
}

export async function getNotificationReconcileState(
  db: Kysely<Database>,
  channel: string,
): Promise<NotificationReconcileState | null> {
  const row = await db
    .selectFrom("notification_cursor")
    .select(["reconciled_through", "reconciled_outbox_id"])
    .where("channel", "=", channel)
    .executeTakeFirst();
  if (row === undefined || row.reconciled_through === null) return null;
  return {
    reconciledThrough: row.reconciled_through instanceof Date
      ? row.reconciled_through.toISOString()
      : row.reconciled_through,
    reconciledOutboxId: Number(row.reconciled_outbox_id),
  };
}

export async function advanceReconciledThrough(
  db: Kysely<Database>,
  channel: string,
  throughAt: string,
  throughId: number,
): Promise<void> {
  // Two worker replicas can finish sweeps out of order. Only move forward, so
  // a slower sweep cannot make the backstop re-scan an older window.
  await sql`
    update notification_cursor
       set reconciled_through = ${throughAt}::timestamptz,
           reconciled_outbox_id = ${throughId},
           updated_at = now()
     where channel = ${channel}
       and (
         reconciled_through is null
         or reconciled_through < ${throughAt}::timestamptz
         or (reconciled_through = ${throughAt}::timestamptz and reconciled_outbox_id < ${throughId})
       )
  `.execute(db);
}

export interface NewNotificationDelivery {
  readonly id: string;
  readonly eventId: string;
  readonly channel: string;
  readonly recipient: string;
  readonly kind: string;
  readonly subject: string;
  readonly body: string;
  readonly link: string;
}

/** Keep one statement well below PostgreSQL's bind-parameter ceiling. */
const INSERT_CHUNK_SIZE = 500;

export async function insertNotificationDeliveries(
  db: Kysely<Database>,
  rows: readonly NewNotificationDelivery[],
): Promise<void> {
  for (let index = 0; index < rows.length; index += INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(index, index + INSERT_CHUNK_SIZE);
    await db
      .insertInto("notification_delivery")
      .values(chunk.map((row) => ({
        id: row.id,
        event_id: row.eventId,
        channel: row.channel,
        recipient: row.recipient,
        kind: row.kind,
        subject: row.subject,
        body: row.body,
        link: row.link,
        status: "pending",
        attempts: 0,
        last_error: null,
        created_at: new Date(),
        sent_at: null,
        claim_token: null,
        claimed_at: null,
      })))
      .onConflict((conflict) => conflict.columns(["event_id", "channel", "recipient"]).doNothing())
      .execute();
  }
}

export interface PendingNotificationDelivery {
  readonly id: string;
  readonly recipient: string;
  readonly kind: string;
  readonly subject: string;
  readonly body: string;
  readonly link: string;
  readonly attempts: number;
}

/**
 * Atomically leases up to `limit` pending deliveries to one worker. Two
 * replicas never receive the same row: the inner SELECT skips rows already
 * locked by a concurrent claim, and the lease makes abandoned claims
 * reclaimable after `leaseSeconds`.
 */
export async function claimPendingNotificationDeliveries(
  db: Kysely<Database>,
  limit: number,
  claimToken: string,
  leaseSeconds: number,
): Promise<readonly PendingNotificationDelivery[]> {
  if (!Number.isInteger(limit) || limit <= 0) return [];
  const lease = Math.max(1, Math.floor(leaseSeconds));
  const result = await sql<{
    readonly id: string;
    readonly recipient: string;
    readonly kind: string;
    readonly subject: string;
    readonly body: string;
    readonly link: string;
    readonly attempts: number | string;
  }>`
    with claimed as (
      select id
        from notification_delivery
       where status = 'pending'
         and attempts < 3
         and (claimed_at is null or claimed_at < now() - (${lease} * interval '1 second'))
       order by created_at asc
       limit ${limit}
       for update skip locked
    )
    update notification_delivery delivery
       set claim_token = ${claimToken}, claimed_at = now()
      from claimed
     where delivery.id = claimed.id
    returning delivery.id, delivery.recipient, delivery.kind,
              delivery.subject, delivery.body, delivery.link, delivery.attempts
  `.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    recipient: row.recipient,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    link: row.link,
    attempts: Number(row.attempts),
  }));
}

export async function markNotificationSent(
  db: Kysely<Database>,
  id: string,
  claimToken: string,
): Promise<boolean> {
  const rows = await db
    .updateTable("notification_delivery")
    .set({
      status: "sent",
      sent_at: new Date(),
      last_error: null,
      claim_token: null,
      claimed_at: null,
    })
    .where("id", "=", id)
    .where("claim_token", "=", claimToken)
    .returning("id")
    .execute();
  return rows.length > 0;
}

export async function markNotificationFailed(
  db: Kysely<Database>,
  id: string,
  claimToken: string,
  error: string,
): Promise<boolean> {
  const rows = await db
    .updateTable("notification_delivery")
    .set({
      attempts: sql`attempts + 1`,
      last_error: error.slice(0, 1000),
      status: sql`case when attempts + 1 >= 3 then 'failed' else 'pending' end`,
      claim_token: null,
      claimed_at: null,
    })
    .where("id", "=", id)
    .where("claim_token", "=", claimToken)
    .returning("id")
    .execute();
  return rows.length > 0;
}

export interface NotificationRecipient {
  readonly email: string;
  readonly publicCode: string;
  readonly activityTitle: string;
}

export async function getRegistrationRecipient(
  db: Kysely<Database>,
  registrationId: string,
): Promise<NotificationRecipient | null> {
  const row = await db
    .selectFrom("registration")
    .innerJoin("activity", "activity.id", "registration.activity_id")
    .innerJoin("local_account", "local_account.actor_id", "registration.participant_id")
    .select([
      "local_account.email as email",
      "activity.public_code as public_code",
      "activity.title as title",
    ])
    .where("registration.id", "=", registrationId)
    .executeTakeFirst();
  if (row === undefined || row.email === null || row.email.trim() === "") return null;
  return { email: row.email, publicCode: row.public_code, activityTitle: row.title };
}

export async function listApprovedParticipantRecipients(
  db: Kysely<Database>,
  activityId: string,
): Promise<readonly NotificationRecipient[]> {
  const rows = await db
    .selectFrom("registration")
    .innerJoin("activity", "activity.id", "registration.activity_id")
    .innerJoin("local_account", "local_account.actor_id", "registration.participant_id")
    .select([
      "local_account.email as email",
      "activity.public_code as public_code",
      "activity.title as title",
    ])
    .where("registration.activity_id", "=", activityId)
    .where("registration.status", "=", "approved")
    .where("local_account.email", "is not", null)
    .execute();
  return rows.flatMap((row) => {
    if (row.email === null || row.email.trim() === "") return [];
    return [{ email: row.email, publicCode: row.public_code, activityTitle: row.title }];
  });
}
