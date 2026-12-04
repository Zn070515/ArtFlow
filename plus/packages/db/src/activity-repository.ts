import type { Activity, ActivityStatus } from "@artflow-plus/domain";
import type { Kysely, Selectable } from "kysely";

import type { ActivityRow, Database } from "./types.js";

type ActivitySelectRow = Selectable<ActivityRow>;

export class StaleRevisionError extends Error {
  readonly code = "STALE_REVISION";

  constructor(activityId: string) {
    super(`Activity ${activityId} changed since it was read.`);
    this.name = "StaleRevisionError";
  }
}

function rowToActivity(row: ActivitySelectRow): Activity {
  const enabledCapabilities =
    typeof row.enabled_capabilities === "string"
      ? (JSON.parse(row.enabled_capabilities) as string[])
      : row.enabled_capabilities;
  return {
    id: row.id,
    title: row.title,
    status: row.status as ActivityStatus,
    revision: row.revision,
    enabledCapabilities,
    activeDefinitionVersion: row.active_definition_version,
  };
}

export async function insertActivity(
  db: Kysely<Database>,
  activity: Activity,
  publicCode = activity.id,
): Promise<void> {
  await db
    .insertInto("activity")
    .values({
      id: activity.id,
      public_code: publicCode,
      title: activity.title,
      status: activity.status,
      revision: activity.revision,
      enabled_capabilities: JSON.stringify([...activity.enabledCapabilities]),
      active_definition_version: activity.activeDefinitionVersion,
    })
    .execute();
}

export interface StoredActivitySummary {
  readonly id: string;
  readonly publicCode: string;
  readonly title: string;
  readonly status: ActivityStatus;
  readonly revision: number;
  readonly enabledCapabilities: readonly string[];
  readonly activeDefinitionVersion: number;
}

function summary(row: ActivitySelectRow): StoredActivitySummary {
  return {
    id: row.id,
    publicCode: row.public_code,
    title: row.title,
    status: row.status as ActivityStatus,
    revision: row.revision,
    enabledCapabilities:
      typeof row.enabled_capabilities === "string"
        ? (JSON.parse(row.enabled_capabilities) as string[])
        : row.enabled_capabilities,
    activeDefinitionVersion: row.active_definition_version,
  };
}

export async function listActivities(
  db: Kysely<Database>,
): Promise<readonly StoredActivitySummary[]> {
  const rows = await db.selectFrom("activity").selectAll().orderBy("title").orderBy("id").execute();
  return rows.map(summary);
}

export interface ActivityPage {
  readonly activities: readonly StoredActivitySummary[];
  readonly total: number;
  readonly statusCounts: Readonly<Record<string, number>>;
}

/** Bounded activity list for organizer surfaces; callers must paginate. */
export async function listActivitiesPage(
  db: Kysely<Database>,
  options: {
    readonly limit: number;
    readonly offset: number;
    readonly search?: string;
    readonly status?: ActivityStatus;
  },
): Promise<ActivityPage> {
  const search = options.search?.trim() ?? "";
  const pattern = search === ""
    ? null
    : `%${search.replace(/[%_\\]/g, (value) => `\\${value}`)}%`;
  let rowsQuery = db.selectFrom("activity").selectAll();
  let countQuery = db.selectFrom("activity")
    .select((expression) => expression.fn.countAll<number>().as("count"));
  if (pattern !== null) {
    rowsQuery = rowsQuery.where((expression) => expression.or([
      expression("title", "ilike", pattern),
      expression("public_code", "ilike", pattern),
    ]));
    countQuery = countQuery.where((expression) => expression.or([
      expression("title", "ilike", pattern),
      expression("public_code", "ilike", pattern),
    ]));
  }
  if (options.status !== undefined) {
    rowsQuery = rowsQuery.where("status", "=", options.status);
    countQuery = countQuery.where("status", "=", options.status);
  }

  const [rows, count, statusRows] = await Promise.all([
    rowsQuery.orderBy("title").orderBy("id")
      .limit(options.limit).offset(options.offset)
      .execute(),
    countQuery.executeTakeFirst(),
    db.selectFrom("activity")
      .select((expression) => [
        "status",
        expression.fn.countAll<number>().as("count"),
      ])
      .groupBy("status")
      .execute(),
  ]);
  return {
    activities: rows.map(summary),
    total: Number(count?.count ?? 0),
    statusCounts: Object.fromEntries(
      statusRows.map((row) => [row.status, Number(row.count)]),
    ),
  };
}

/** Returns the requested activities in request order; unknown ids are skipped. */
export async function listActivitiesByIds(
  db: Kysely<Database>,
  activityIds: readonly string[],
): Promise<readonly StoredActivitySummary[]> {
  const ids = [...new Set(activityIds)];
  if (ids.length === 0) return [];
  const rows = await db.selectFrom("activity").selectAll().where("id", "in", ids).execute();
  const byId = new Map(rows.map((row) => [row.id, summary(row)]));
  return ids.map((id) => byId.get(id)).filter((row): row is StoredActivitySummary => row !== undefined);
}

export async function getActivitySummary(
  db: Kysely<Database>,
  activityId: string,
): Promise<StoredActivitySummary | null> {
  const row = await db.selectFrom("activity").selectAll().where("id", "=", activityId).executeTakeFirst();
  return row === undefined ? null : summary(row);
}

export async function getActivityByPublicCode(
  db: Kysely<Database>,
  publicCode: string,
): Promise<StoredActivitySummary | null> {
  const row = await db.selectFrom("activity").selectAll().where("public_code", "=", publicCode).executeTakeFirst();
  return row === undefined ? null : summary(row);
}

export async function getActivity(
  db: Kysely<Database>,
  activityId: string,
): Promise<Activity | null> {
  const row = await db
    .selectFrom("activity")
    .selectAll()
    .where("id", "=", activityId)
    .executeTakeFirst();
  return row === undefined ? null : rowToActivity(row);
}

/** Lock order starts here (CONC-02); callers must re-read after this lock. */
export async function getActivityForUpdate(
  trx: Kysely<Database>,
  activityId: string,
): Promise<Activity | null> {
  const row = await trx
    .selectFrom("activity")
    .selectAll()
    .where("id", "=", activityId)
    .forUpdate()
    .executeTakeFirst();
  return row === undefined ? null : rowToActivity(row);
}

/**
 * CAS update used inside a command transaction. Receipts and outbox rows are
 * written by the command service, not here, so one command has one receipt.
 */
export async function updateActivity(
  trx: Kysely<Database>,
  activity: Activity,
  expectedRevision: number,
): Promise<Activity> {
  const row = await trx
    .updateTable("activity")
    .set({
      title: activity.title,
      status: activity.status,
      revision: activity.revision,
      enabled_capabilities: JSON.stringify([...activity.enabledCapabilities]),
      active_definition_version: activity.activeDefinitionVersion,
    })
    .where("id", "=", activity.id)
    .where("revision", "=", expectedRevision)
    .returningAll()
    .executeTakeFirst();
  if (row === undefined) {
    throw new StaleRevisionError(activity.id);
  }
  return rowToActivity(row);
}
