import type { Kysely, Selectable } from "kysely";

import type { Database, MaterialUploadSessionRow } from "./types.js";

export type MaterialUploadSessionStatus =
  | "receiving"
  | "finalizing"
  | "completed"
  | "failed"
  | "expired";

export interface StoredMaterialUploadSession {
  readonly id: string;
  readonly materialId: string;
  readonly activityId: string;
  readonly actorId: string;
  readonly expectedBytes: number;
  readonly receivedBytes: number;
  readonly tempPath: string;
  readonly status: MaterialUploadSessionStatus;
  readonly lastError: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function session(row: Selectable<MaterialUploadSessionRow>): StoredMaterialUploadSession {
  return {
    id: row.id,
    materialId: row.material_id,
    activityId: row.activity_id,
    actorId: row.actor_id,
    expectedBytes: row.expected_bytes,
    receivedBytes: row.received_bytes,
    tempPath: row.temp_path,
    status: row.status as MaterialUploadSessionStatus,
    lastError: row.last_error,
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function insertMaterialUploadSession(
  trx: Kysely<Database>,
  value: StoredMaterialUploadSession,
): Promise<void> {
  await trx
    .insertInto("material_upload_session")
    .values({
      id: value.id,
      material_id: value.materialId,
      activity_id: value.activityId,
      actor_id: value.actorId,
      expected_bytes: value.expectedBytes,
      received_bytes: value.receivedBytes,
      temp_path: value.tempPath,
      status: value.status,
      last_error: value.lastError,
      expires_at: new Date(value.expiresAt),
      created_at: new Date(value.createdAt),
      updated_at: new Date(value.updatedAt),
    })
    .execute();
}

export async function getMaterialUploadSession(
  db: Kysely<Database>,
  id: string,
): Promise<StoredMaterialUploadSession | null> {
  const row = await db
    .selectFrom("material_upload_session")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirst();
  return row === undefined ? null : session(row);
}

export async function getMaterialUploadSessionForUpdate(
  trx: Kysely<Database>,
  id: string,
): Promise<StoredMaterialUploadSession | null> {
  const row = await trx
    .selectFrom("material_upload_session")
    .selectAll()
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  return row === undefined ? null : session(row);
}

export async function getActiveMaterialUploadSessionForUpdate(
  trx: Kysely<Database>,
  materialId: string,
): Promise<StoredMaterialUploadSession | null> {
  const row = await trx
    .selectFrom("material_upload_session")
    .selectAll()
    .where("material_id", "=", materialId)
    .where("status", "in", ["receiving", "finalizing"])
    .forUpdate()
    .executeTakeFirst();
  return row === undefined ? null : session(row);
}

export async function updateMaterialUploadSessionProgress(
  trx: Kysely<Database>,
  id: string,
  receivedBytes: number,
): Promise<void> {
  await trx
    .updateTable("material_upload_session")
    .set({ received_bytes: receivedBytes, updated_at: new Date() })
    .where("id", "=", id)
    .execute();
}

export async function updateMaterialUploadSessionStatus(
  trx: Kysely<Database>,
  id: string,
  status: MaterialUploadSessionStatus,
  lastError: string | null = null,
): Promise<void> {
  await trx
    .updateTable("material_upload_session")
    .set({ status, last_error: lastError, updated_at: new Date() })
    .where("id", "=", id)
    .execute();
}

export async function deleteMaterialUploadSession(
  trx: Kysely<Database>,
  id: string,
): Promise<void> {
  await trx.deleteFrom("material_upload_session").where("id", "=", id).execute();
}
