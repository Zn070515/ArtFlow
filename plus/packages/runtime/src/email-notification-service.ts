import { createHash, randomUUID } from "node:crypto";

import type { Database } from "@artflow-plus/db";
import {
  advanceNotificationCursor,
  advanceReconciledThrough,
  claimPendingNotificationDeliveries,
  getNotificationCursorState,
  getNotificationReconcileState,
  getOutboxHead,
  getRegistrationRecipient,
  insertNotificationDeliveries,
  listApprovedParticipantRecipients,
  markNotificationFailed,
  markNotificationSent,
  readOutboxAfter,
  readOutboxForReconcile,
  type NewNotificationDelivery,
  type NotificationRecipient,
  type OutboxNotificationEvent,
} from "@artflow-plus/db";
import type { Kysely } from "kysely";

import type { Mailer } from "./mail-service.js";

const CHANNEL = "email";
const MAX_EVENTS_PER_PASS = 100;
/** Bound one pass; a single large event is still processed in full. */
const MAX_DELIVERIES_PER_PASS = 5_000;
/**
 * Events younger than this are not consumed yet. A row allocated just before
 * a concurrent transaction commits can otherwise be skipped forever by the
 * id cursor; waiting longer than any command transaction makes it visible.
 */
const DEFAULT_SETTLE_MS = 120_000;
/**
 * The reconcile sweep trails the outbox by this much. It is the explicit
 * bound for a transaction that commits later than its event timestamp: any
 * commit within the hour is replayed idempotently.
 */
const RECONCILE_LAG_MS = 60 * 60_000;
/** A crashed worker's claim becomes claimable again after this lease. */
const CLAIM_LEASE_SECONDS = 600;

export interface EnqueueEmailOptions {
  readonly limit?: number;
  readonly settleMs?: number;
  readonly reconcileLagMs?: number;
  readonly now?: Date;
}

export function emailNotificationsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ARTFLOW_PLUS_EMAIL_NOTIFICATIONS === "1";
}

function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.ARTFLOW_PLUS_APP_BASE_URL ?? "http://127.0.0.1:4173").replace(/\/+$/, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function deliveryId(eventId: string, recipient: string): string {
  return `${eventId}:email:${createHash("sha256").update(recipient).digest("hex").slice(0, 24)}`;
}

function registrationId(payload: unknown): string | null {
  if (payload === null || typeof payload !== "object") return null;
  const value = (payload as { registrationId?: unknown }).registrationId;
  return typeof value === "string" && value !== "" ? value : null;
}

function reviewDecision(payload: unknown): { status: string; note: string } {
  const record = payload !== null && typeof payload === "object"
    ? payload as { status?: unknown; note?: unknown }
    : {};
  return {
    status: typeof record.status === "string" ? record.status : "reviewed",
    note: typeof record.note === "string" ? record.note : "",
  };
}

function render(
  kind: string,
  recipient: NotificationRecipient,
  payload: unknown,
): NewNotificationDelivery {
  const base = appBaseUrl();
  const title = recipient.activityTitle || recipient.publicCode;
  const meLink = `${base}/me/${encodeURIComponent(recipient.publicCode)}`;
  const programLink = `${base}/program/${encodeURIComponent(recipient.publicCode)}`;
  const resultLink = `${base}/results/${encodeURIComponent(recipient.publicCode)}`;
  let subject: string;
  let text: string;
  let link: string;
  if (kind === "registration_submitted") {
    subject = `已收到你的报名：${title}`;
    text = `你的报名已提交。可以在 ArtFlow 个人中心查看审核状态和材料要求。`;
    link = meLink;
  } else if (kind === "registration_reviewed") {
    const decision = reviewDecision(payload);
    const label = decision.status === "approved"
      ? "已通过"
      : decision.status === "needs_supplement"
        ? "需要补充材料"
        : decision.status === "rejected"
          ? "未通过"
          : "已更新";
    subject = `报名审核结果：${title}`;
    text = `你的报名状态：${label}。${decision.note === "" ? "" : `\n审核意见：${decision.note}`}`;
    link = meLink;
  } else if (kind === "schedule_released") {
    subject = `节目单已发布：${title}`;
    text = "最新节目单已发布，可以在公开活动页查看。";
    link = programLink;
  } else {
    subject = `正式赛果已发布：${title}`;
    text = "正式赛果已发布，可以在公开结果页查看。";
    link = resultLink;
  }
  const body = `${text}\n\n${link}`;
  const html = `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p><p><a href="${escapeHtml(link)}">打开 ArtFlow</a></p>`;
  return {
    id: deliveryId("pending", recipient.email),
    eventId: "pending",
    channel: CHANNEL,
    recipient: recipient.email,
    kind,
    subject,
    body,
    link,
  };
}

async function recipientsFor(
  db: Kysely<Database>,
  event: { readonly type: string; readonly activityId: string; readonly payload: unknown },
): Promise<{ readonly kind: string; readonly recipients: readonly NotificationRecipient[]; readonly payload?: unknown } | null> {
  if (event.type === "RegistrationSubmitted") {
    const id = registrationId(event.payload);
    const recipient = id === null ? null : await getRegistrationRecipient(db, id);
    return recipient === null ? null : { kind: "registration_submitted", recipients: [recipient] };
  }
  if (event.type === "RegistrationReviewed") {
    const id = registrationId(event.payload);
    const recipient = id === null ? null : await getRegistrationRecipient(db, id);
    return recipient === null ? null : { kind: "registration_reviewed", recipients: [recipient], payload: event.payload };
  }
  if (event.type === "ScheduleReleased") {
    return { kind: "schedule_released", recipients: await listApprovedParticipantRecipients(db, event.activityId) };
  }
  if (event.type === "ResultReleased") {
    return { kind: "result_released", recipients: await listApprovedParticipantRecipients(db, event.activityId) };
  }
  return null;
}

async function prepareEventRows(
  db: Kysely<Database>,
  event: OutboxNotificationEvent,
): Promise<NewNotificationDelivery[]> {
  // TEST/REHEARSAL facts must never leave the building as participant email.
  if (event.mode !== undefined && event.mode !== "formal") return [];
  const resolved = await recipientsFor(db, event);
  if (resolved === null) return [];
  return resolved.recipients.map((recipient) => ({
    ...render(resolved.kind, recipient, resolved.payload),
    id: deliveryId(event.eventId, recipient.email),
    eventId: event.eventId,
  }));
}

/**
 * The forward cursor is fast but can pass an event allocated before a late
 * commit. This sweep re-reads committed events in timestamp order one hour
 * behind, after any realistic commit delay, and relies on the unique
 * (event, channel, recipient) key to make the replay harmless.
 */
async function reconcileEmailNotifications(
  db: Kysely<Database>,
  options: EnqueueEmailOptions,
  now: Date,
): Promise<number> {
  const state = await getNotificationReconcileState(db, CHANNEL);
  if (state === null) return 0;
  const lagMs = Math.max(options.reconcileLagMs ?? RECONCILE_LAG_MS, 0);
  const before = new Date(now.getTime() - lagMs).toISOString();
  if (before <= state.reconciledThrough) return 0;
  const events = await readOutboxForReconcile(
    db,
    state.reconciledThrough,
    state.reconciledOutboxId,
    before,
    MAX_EVENTS_PER_PASS,
  );
  const prepared: { readonly occurredAt: string; readonly id: number; readonly rows: NewNotificationDelivery[] }[] = [];
  let enqueued = 0;
  for (const event of events) {
    const rows = await prepareEventRows(db, event);
    prepared.push({ occurredAt: event.occurredAt, id: event.id, rows });
    enqueued += rows.length;
  }
  const last = prepared[prepared.length - 1];
  const nextAt = last?.occurredAt ?? before;
  const nextId = last?.id ?? 0;
  await db.transaction().execute(async (trx) => {
    for (const item of prepared) {
      await insertNotificationDeliveries(trx, item.rows);
    }
    await advanceReconciledThrough(trx, CHANNEL, nextAt, nextId);
  });
  return enqueued;
}

export async function enqueueEmailNotifications(
  db: Kysely<Database>,
  options: EnqueueEmailOptions = {},
): Promise<{ readonly enqueued: number }> {
  if (!emailNotificationsEnabled()) return { enqueued: 0 };
  const state = await getNotificationCursorState(db, CHANNEL);
  if (state === null) {
    // First enable: start at the head so historical events are not emailed.
    // Persist even a zero head; otherwise an empty outbox leaves no cursor,
    // and the next pass treats the first real event as history.
    const head = await getOutboxHead(db);
    await advanceNotificationCursor(db, CHANNEL, head);
    return { enqueued: 0 };
  }
  const now = options.now ?? new Date();
  const settleMs = Math.max(options.settleMs ?? DEFAULT_SETTLE_MS, 0);
  const cutoff = now.getTime() - settleMs;
  const events = await readOutboxAfter(db, state.lastOutboxId, Math.min(options.limit ?? MAX_EVENTS_PER_PASS, MAX_EVENTS_PER_PASS));
  const eligible: OutboxNotificationEvent[] = [];
  for (const event of events) {
    if (new Date(event.occurredAt).getTime() > cutoff) break;
    eligible.push(event);
  }

  let enqueued = 0;
  if (eligible.length > 0) {
    const prepared: { readonly id: number; readonly rows: NewNotificationDelivery[] }[] = [];
    for (const event of eligible) {
      const rows = await prepareEventRows(db, event);
      prepared.push({ id: event.id, rows });
      enqueued += rows.length;
      if (enqueued >= MAX_DELIVERIES_PER_PASS) break;
    }
    const lastId = prepared[prepared.length - 1]?.id ?? state.lastOutboxId;
    await db.transaction().execute(async (trx) => {
      for (const item of prepared) {
        await insertNotificationDeliveries(trx, item.rows);
      }
      await advanceNotificationCursor(trx, CHANNEL, lastId);
    });
  }

  const reconciled = await reconcileEmailNotifications(db, options, now);
  return { enqueued: enqueued + reconciled };
}

export async function deliverPendingEmailNotifications(
  db: Kysely<Database>,
  mailer: Mailer | null,
  options: { readonly limit?: number } = {},
): Promise<{ readonly sent: number; readonly failed: number }> {
  if (mailer?.sendNotification === undefined) return { sent: 0, failed: 0 };
  const claimToken = randomUUID();
  const pending = await claimPendingNotificationDeliveries(
    db,
    Math.min(options.limit ?? 100, 100),
    claimToken,
    CLAIM_LEASE_SECONDS,
  );
  let sent = 0;
  let failed = 0;
  for (const delivery of pending) {
    try {
      await mailer.sendNotification({
        to: delivery.recipient,
        subject: delivery.subject,
        text: delivery.body,
        html: `<p>${escapeHtml(delivery.body).replace(/\n/g, "<br>")}</p><p><a href="${escapeHtml(delivery.link)}">打开 ArtFlow</a></p>`,
      });
      if (await markNotificationSent(db, delivery.id, claimToken)) sent += 1;
    } catch (error) {
      const marked = await markNotificationFailed(
        db,
        delivery.id,
        claimToken,
        error instanceof Error ? error.message : String(error),
      );
      if (marked) failed += 1;
    }
  }
  return { sent, failed };
}
