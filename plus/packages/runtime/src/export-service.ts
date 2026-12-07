import { randomUUID } from "node:crypto";

import type { Database, StoredRegistration } from "@artflow-plus/db";
import {
  getActivity,
  insertAudit,
  listCurrentScoreFacts,
  listMaterials,
  listRegistrationsLimited,
  listRoundsForActivity,
  listVoteOptions,
  listVoteSessionsForActivity,
  readValidVoteTally,
  registration as mapRegistration,
} from "@artflow-plus/db";
import { DomainError, hasPermission } from "@artflow-plus/domain";
import type { ExecutionMode } from "@artflow-plus/domain";
import { sql, type Kysely } from "kysely";

import { runtimeActor, type RuntimeDeps } from "./deps.js";

export type ExportKind = "registrations" | "materials" | "scores" | "votes";
export type ExportFormat = "csv" | "docx" | "xlsx";
export type ExportCell = string | number | boolean;

/** Hard row budget so one export cannot exhaust the API process. */
export const EXPORT_ROW_LIMIT = 50_000;

function requireWithinLimit(rowCount: number): void {
  if (rowCount > EXPORT_ROW_LIMIT) {
    throw new DomainError(
      "EXPORT_TOO_LARGE",
      `The export exceeds ${EXPORT_ROW_LIMIT} rows; narrow the activity data before exporting.`,
    );
  }
}

/**
 * One authorized, renderer-agnostic export. CSV, DOCX, and XLSX all consume the
 * same table so a format can never quietly change the rows an operator sees.
 */
export interface ExportTable {
  readonly activityId: string;
  readonly kind: ExportKind;
  readonly title: string;
  readonly filenameStem: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly ExportCell[])[];
}

function answerText(registration: StoredRegistration, keys: readonly string[]): string {
  for (const key of keys) {
    const value = registration.answers[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/**
 * Operator text can contain newlines (review notes, free-form answers). OOXML
 * text runs cannot carry control characters, so flatten them before any format
 * sees the table; CSV also benefits from the same stable shape.
 */
function plainText(value: unknown): string {
  return String(value ?? "").replace(/[\u0000-\u001F\u007F]/g, " ");
}

function cell(value: unknown): string {
  const text = plainText(value);
  // Spreadsheet applications evaluate a leading =, +, -, @, tab, or carriage
  // return even inside quotes. A leading apostrophe keeps operator-supplied
  // text as text; DOCX/XLSX already use explicit text cells.
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${guarded.split('"').join('""')}"`;
}

export function exportHeaders(kind: ExportKind): readonly string[] {
  switch (kind) {
    case "registrations":
      return ["participantId", "name", "studentId", "song", "status", "revision", "reviewNote"];
    case "materials":
      return [
        "participantId",
        "questionKey",
        "originalName",
        "contentType",
        "byteLength",
        "status",
        "contentReady",
      ];
    case "scores":
      return ["mode", "roundKey", "performanceId", "contestantId", "judgeId", "total", "source"];
    case "votes":
      return ["sessionId", "status", "optionId", "candidateId", "count", "totalBallots"];
  }
}

async function requireExportPermission(
  actor: Parameters<typeof hasPermission>[0],
  kind: ExportKind,
): Promise<void> {
  const allowed =
    kind === "registrations" || kind === "materials"
      ? hasPermission(actor, "registration.review") || hasPermission(actor, "registration.manage")
      : kind === "scores"
        ? hasPermission(actor, "competition.manage")
        : hasPermission(actor, "result.manage") || hasPermission(actor, "voting.manage");
  if (!allowed) throw new DomainError("FORBIDDEN", `The actor cannot export ${kind}.`);
}

async function registrationTable(
  db: Kysely<Database>,
  activityId: string,
): Promise<{ headers: readonly string[]; rows: readonly (readonly ExportCell[])[] }> {
  const registrations = await listRegistrationsLimited(db, activityId, EXPORT_ROW_LIMIT + 1);
  requireWithinLimit(registrations.length);
  return {
    headers: exportHeaders("registrations"),
    rows: registrations.map((registration) => [
      registration.participantId,
      answerText(registration, ["name", "displayName"]),
      answerText(registration, ["student_id", "studentId"]),
      answerText(registration, ["song", "program"]),
      registration.status,
      registration.revision,
      registration.reviewNote ?? "",
    ]),
  };
}

async function materialTable(
  db: Kysely<Database>,
  activityId: string,
): Promise<{ headers: readonly string[]; rows: readonly (readonly ExportCell[])[] }> {
  const registrations = await listRegistrationsLimited(db, activityId, EXPORT_ROW_LIMIT + 1);
  requireWithinLimit(registrations.length);
  const rows: ExportCell[][] = [];
  for (const registration of registrations) {
    const materials = await listMaterials(db, registration.id);
    for (const material of materials) {
      requireWithinLimit(rows.length + 1);
      rows.push([
        registration.participantId,
        material.questionKey,
        material.originalName,
        material.contentType,
        material.byteLength,
        material.status,
        material.contentReady === true,
      ]);
    }
  }
  return {
    headers: exportHeaders("materials"),
    rows,
  };
}

async function scoreTable(
  db: Kysely<Database>,
  activityId: string,
): Promise<{ headers: readonly string[]; rows: readonly (readonly ExportCell[])[] }> {
  const modes: readonly ExecutionMode[] = ["test", "rehearsal", "formal"];
  const rounds = await listRoundsForActivity(db, activityId);
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const rows: ExportCell[][] = [];
  for (const mode of modes) {
    for (const round of rounds) {
      const facts = await listCurrentScoreFacts(db, round.id, mode);
      for (const fact of facts) {
        requireWithinLimit(rows.length + 1);
        rows.push([
          mode,
          roundById.get(fact.roundId)?.roundKey ?? fact.roundId,
          fact.performanceId,
          fact.contestantId,
          fact.judgeId,
          fact.total,
          fact.source,
        ]);
      }
    }
  }
  return {
    headers: exportHeaders("scores"),
    rows,
  };
}

async function voteTable(
  db: Kysely<Database>,
  activityId: string,
): Promise<{ headers: readonly string[]; rows: readonly (readonly ExportCell[])[] }> {
  const sessions = await listVoteSessionsForActivity(db, activityId);
  const rows: ExportCell[][] = [];
  for (const session of sessions) {
    const [options, tally] = await Promise.all([
      listVoteOptions(db, session.id),
      readValidVoteTally(db, session.id),
    ]);
    for (const option of options) {
      requireWithinLimit(rows.length + 1);
      rows.push([
        session.id,
        session.status,
        option.id,
        option.candidateId,
        tally.countsByOption[option.id] ?? 0,
        tally.totalBallots,
      ]);
    }
  }
  return {
    headers: exportHeaders("votes"),
    rows,
  };
}

/** Reads the authorized table without writing an audit entry yet. */
export async function exportActivityTable(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly kind: ExportKind },
): Promise<ExportTable> {
  await requireExportPermission(runtimeActor(deps), input.kind);
  const activity = await getActivity(db, input.activityId);
  if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
  const table =
    input.kind === "registrations" ? await registrationTable(db, input.activityId)
      : input.kind === "materials" ? await materialTable(db, input.activityId)
        : input.kind === "scores" ? await scoreTable(db, input.activityId)
          : await voteTable(db, input.activityId);
  requireWithinLimit(table.rows.length);
  return {
    activityId: input.activityId,
    kind: input.kind,
    title: plainText(activity.title),
    filenameStem: `activity-${input.activityId}-${input.kind}`,
    headers: table.headers.map(plainText),
    rows: table.rows.map((row) =>
      row.map((value) => (typeof value === "string" ? plainText(value) : value))
    ),
  };
}

/** Every successful export writes exactly one audit entry. */
export async function recordExportAudit(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  table: ExportTable,
  format: ExportFormat,
  rowCount?: number,
): Promise<void> {
  const actor = runtimeActor(deps);
  await db.transaction().execute(async (trx) => {
    await insertAudit(trx, {
      commandId: `export-${randomUUID()}`,
      activityId: table.activityId,
      capability: "export",
      commandType: `export.${table.kind}`,
      actor,
      detail: { kind: table.kind, format, rows: rowCount ?? table.rows.length },
    });
  });
}

const EXPORT_BATCH_SIZE = 500;

async function* streamRegistrations(
  db: Kysely<Database>,
  activityId: string,
): AsyncIterable<StoredRegistration> {
  let cursor = "";
  for (;;) {
    const rows = await db.selectFrom("registration").selectAll()
      .where("activity_id", "=", activityId)
      .where("id", ">", cursor)
      .orderBy("id")
      .limit(EXPORT_BATCH_SIZE)
      .execute();
    for (const row of rows) {
      cursor = row.id;
      yield mapRegistration(row);
    }
    if (rows.length < EXPORT_BATCH_SIZE) return;
  }
}

interface ExportMaterialRow {
  readonly participantId: string;
  readonly questionKey: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly status: string;
  readonly contentReady: boolean;
}

async function* streamMaterials(
  db: Kysely<Database>,
  activityId: string,
): AsyncIterable<ExportMaterialRow> {
  let cursor = "";
  for (;;) {
    const rows = await db.selectFrom("material")
      .innerJoin("registration", "registration.id", "material.registration_id")
      .select([
        "material.id as id",
        "registration.participant_id as participant_id",
        "material.question_key as question_key",
        "material.original_name as original_name",
        "material.content_type as content_type",
        "material.byte_length as byte_length",
        "material.status as status",
        "material.content_ready as content_ready",
      ])
      .where("material.activity_id", "=", activityId)
      .where("material.id", ">", cursor)
      .orderBy("material.id")
      .limit(EXPORT_BATCH_SIZE)
      .execute();
    for (const row of rows) {
      cursor = row.id;
      yield {
        participantId: row.participant_id,
        questionKey: row.question_key,
        originalName: row.original_name,
        contentType: row.content_type,
        byteLength: row.byte_length,
        status: row.status,
        contentReady: row.content_ready === true,
      };
    }
    if (rows.length < EXPORT_BATCH_SIZE) return;
  }
}

interface ExportScoreRow {
  readonly mode: string;
  readonly roundKey: string;
  readonly performanceId: string;
  readonly contestantId: string;
  readonly judgeId: string;
  readonly total: string;
  readonly source: string;
}

async function* streamScores(
  db: Kysely<Database>,
  activityId: string,
): AsyncIterable<ExportScoreRow> {
  let cursor = "";
  for (;;) {
    const rows = await db.selectFrom("score_fact")
      .innerJoin("competition_round", "competition_round.id", "score_fact.round_id")
      .select([
        "score_fact.id as id",
        "score_fact.mode as mode",
        "competition_round.round_key as round_key",
        "score_fact.performance_id as performance_id",
        "score_fact.contestant_id as contestant_id",
        "score_fact.judge_id as judge_id",
        "score_fact.total as total",
        "score_fact.source as source",
      ])
      .where("score_fact.activity_id", "=", activityId)
      .where("score_fact.current", "=", true)
      .where(sql<boolean>`competition_round.kind = 'standard'`)
      .where("score_fact.id", ">", cursor)
      .orderBy("score_fact.id")
      .limit(EXPORT_BATCH_SIZE)
      .execute();
    for (const row of rows) {
      cursor = row.id;
      yield {
        mode: row.mode,
        roundKey: row.round_key,
        performanceId: row.performance_id,
        contestantId: row.contestant_id,
        judgeId: row.judge_id,
        total: row.total,
        source: row.source,
      };
    }
    if (rows.length < EXPORT_BATCH_SIZE) return;
  }
}

async function* exportRows(
  db: Kysely<Database>,
  kind: ExportKind,
  activityId: string,
): AsyncIterable<readonly ExportCell[]> {
  if (kind === "registrations") {
    for await (const registration of streamRegistrations(db, activityId)) {
      yield [
        registration.participantId,
        answerText(registration, ["name", "displayName"]),
        answerText(registration, ["student_id", "studentId"]),
        answerText(registration, ["song", "program"]),
        registration.status,
        registration.revision,
        registration.reviewNote ?? "",
      ];
    }
    return;
  }
  if (kind === "materials") {
    for await (const material of streamMaterials(db, activityId)) {
      yield [
        material.participantId,
        material.questionKey,
        material.originalName,
        material.contentType,
        material.byteLength,
        material.status,
        material.contentReady,
      ];
    }
    return;
  }
  if (kind === "scores") {
    for await (const score of streamScores(db, activityId)) {
      yield [
        score.mode,
        score.roundKey,
        score.performanceId,
        score.contestantId,
        score.judgeId,
        score.total,
        score.source,
      ];
    }
    return;
  }
  const sessions = await listVoteSessionsForActivity(db, activityId);
  for (const session of sessions) {
    const [options, tally] = await Promise.all([
      listVoteOptions(db, session.id),
      readValidVoteTally(db, session.id),
    ]);
    for (const option of options) {
      yield [
        session.id,
        session.status,
        option.id,
        option.candidateId,
        tally.countsByOption[option.id] ?? 0,
        tally.totalBallots,
      ];
    }
  }
}

export interface CsvStreamExport {
  readonly filenameStem: string;
  readonly body: AsyncIterable<string>;
}

/**
 * Streams the authorized CSV rows from a database cursor. The audit entry is
 * written only after the generator reaches the end; a client abort or a
 * mid-stream fault leaves no "completed export" audit.
 */
export async function streamActivityCsv(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly kind: ExportKind },
): Promise<CsvStreamExport> {
  await requireExportPermission(runtimeActor(deps), input.kind);
  const activity = await getActivity(db, input.activityId);
  if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
  const headers = exportHeaders(input.kind);
  const filenameStem = `activity-${input.activityId}-${input.kind}`;
  const title = plainText(activity.title);

  async function* lines(): AsyncGenerator<string> {
    // Excel on Windows treats a BOM-less UTF-8 CSV as the system code page and
    // garbles Chinese names. The BOM is part of the file, not a cell value.
    yield `\uFEFF${headers.map(cell).join(",")}\n`;
    let rowCount = 0;
    for await (const row of exportRows(db, input.kind, input.activityId)) {
      rowCount += 1;
      requireWithinLimit(rowCount);
      yield `${row.map(cell).join(",")}\n`;
    }
    await recordExportAudit(
      db,
      deps,
      {
        activityId: input.activityId,
        kind: input.kind,
        title,
        filenameStem,
        headers,
        rows: [],
      },
      "csv",
      rowCount,
    );
  }

  return { filenameStem, body: lines() };
}

/** CSV stays a pure serializer; the route audits after the render succeeds. */
export function serializeCsv(table: ExportTable): string {
  const lines = [
    table.headers.map(cell).join(","),
    ...table.rows.map((row) => row.map(cell).join(",")),
  ];
  return `\uFEFF${lines.join("\n")}\n`;
}

