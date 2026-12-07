import type { Database } from "@artflow-plus/db";
import { rm } from "node:fs/promises";
import type { Kysely } from "kysely";

export interface MaterialUploadSweepResult {
  readonly expired: number;
  readonly removed: number;
}

const HOUR_MS = 60 * 60 * 1000;

async function safeRemove(path: string): Promise<void> {
  await rm(path, { force: true }).catch(() => undefined);
}

/**
 * API-owned maintenance. Staging files live in the API container's temp
 * directory, so the worker (a different container) cannot remove them. The
 * sweep is idempotent and uses SKIP LOCKED, but a multi-replica deployment
 * still needs a shared temp volume for every replica to see the same files.
 */
export async function sweepExpiredMaterialUploadSessions(
  db: Kysely<Database>,
  options: {
    readonly now?: Date;
    readonly limit?: number;
    readonly expiredGraceMs?: number;
    readonly finalizingStaleMs?: number;
    readonly terminalRetentionMs?: number;
  } = {},
): Promise<MaterialUploadSweepResult> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 100;
  const expiredGraceMs = options.expiredGraceMs ?? HOUR_MS;
  // A finalize touches the row to `finalizing` and normally finishes in
  // seconds. Only a stuck finalize is expired, and only after a generous gap.
  const staleFinalizing = new Date(now.getTime() - (options.finalizingStaleMs ?? 2 * HOUR_MS));
  const terminalCutoff = new Date(
    now.getTime() - (options.terminalRetentionMs ?? 7 * 24 * HOUR_MS),
  );

  const marked = await db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom("material_upload_session")
      .select(["id", "temp_path"])
      .where((expression) =>
        expression.or([
          expression.and([
            expression("status", "=", "receiving"),
            expression("expires_at", "<=", now),
          ]),
          expression.and([
            expression("status", "=", "finalizing"),
            expression("updated_at", "<=", staleFinalizing),
          ]),
        ]),
      )
      .orderBy("expires_at", "asc")
      .limit(limit)
      .forUpdate()
      .skipLocked()
      .execute();
    if (rows.length > 0) {
      await trx
        .updateTable("material_upload_session")
        .set({ status: "expired", updated_at: now })
        .where("id", "in", rows.map((row) => row.id))
        .execute();
    }
    return rows;
  });
  for (const row of marked) await safeRemove(row.temp_path);

  const expired = await db
    .selectFrom("material_upload_session")
    .select(["id", "temp_path"])
    .where("status", "=", "expired")
    .where("updated_at", "<=", new Date(now.getTime() - expiredGraceMs))
    .orderBy("updated_at", "asc")
    .limit(limit)
    .execute();
  for (const row of expired) await safeRemove(row.temp_path);
  if (expired.length > 0) {
    await db
      .deleteFrom("material_upload_session")
      .where("id", "in", expired.map((row) => row.id))
      .execute();
  }

  // Completed and failed sessions are terminal; keep the row briefly for
  // debugging, then release the staging file and the row.
  const terminal = await db
    .selectFrom("material_upload_session")
    .select(["id", "temp_path"])
    .where("status", "in", ["completed", "failed"])
    .where("updated_at", "<=", terminalCutoff)
    .orderBy("updated_at", "asc")
    .limit(limit)
    .execute();
  for (const row of terminal) await safeRemove(row.temp_path);
  if (terminal.length > 0) {
    await db
      .deleteFrom("material_upload_session")
      .where("id", "in", terminal.map((row) => row.id))
      .execute();
  }

  return { expired: marked.length, removed: expired.length + terminal.length };
}
