import { createHash, randomUUID } from "node:crypto";

import type {
  Database,
  SessionRecord,
  StoredArchivePackage,
  StoredResultRelease,
  StoredStageResult,
} from "@artflow-plus/db";
import {
  deleteArchiveOrphan,
  demoteCurrentArchivePackages,
  findActivityPublicProfile,
  getActivityForUpdate,
  getArchivePackage,
  getCurrentArchivePackage,
  insertArchiveOrphan,
  insertArchivePackage,
  isArchiveKeyReferenced,
  listArchiveOrphansDue,
  recordArchiveOrphanFailure,
  listActiveResultReleases,
  listArchivePackages,
  listCurrentGroupingMemberships,
  listGroupingGroups,
  listGroupingStages,
  listResultReleases,
  listRoundsForActivity,
  listStageResults,
  listUnsettledCorrectionsForActivity,
  listVoteSessionsForActivity,
  maxArchiveVersion,
  readEventsSince,
  updateActivity,
  listSessionRecords,
} from "@artflow-plus/db";
import {
  archiveActivity as archiveActivityDomain,
  DomainError,
  requirePermission,
  unarchiveActivity as unarchiveActivityDomain,
} from "@artflow-plus/domain";
import type { Activity, ArchiveSummary, RuntimeEvent } from "@artflow-plus/domain";
import { sql, type Kysely } from "kysely";

import { buildArchivePackage } from "./archive-package.js";
import type { ArchiveStorage, StoredArchiveFile } from "./archive-storage.js";
import { executeCommand, type CommandOutcome } from "./command.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";
import { appendEngineEvent } from "./events.js";
import { idFromCommand } from "./hash.js";

function requireCapability(activity: Activity, key: string): void {
  if (!activity.enabledCapabilities.includes(key)) {
    throw new DomainError("CAPABILITY_NOT_ENABLED", `Capability ${key} is not enabled on this activity.`);
  }
}

function requireStorage(deps: RuntimeDeps): ArchiveStorage {
  if (deps.archiveStorage === undefined) {
    throw new DomainError("INVALID_INPUT", "Archive storage is not configured.");
  }
  return deps.archiveStorage;
}

async function requireArchiveClosure(
  trx: Kysely<Database>,
  activity: Activity,
  sessions: readonly SessionRecord[],
): Promise<void> {
  if (sessions.some((session) => session.status === "running")) {
    throw new DomainError("ACTIVITY_HAS_RUNNING_SESSIONS", "Close every execution session before archiving.");
  }
  if (activity.enabledCapabilities.includes("publishing")) {
    const active = await listActiveResultReleases(trx, activity.id);
    if (active.length === 0) {
      throw new DomainError("ARCHIVE_RESULT_NOT_RELEASED", "Publish at least one active result release before archiving.");
    }
  }
  if (activity.enabledCapabilities.includes("competition")) {
    const rounds = await listRoundsForActivity(trx, activity.id);
    if (rounds.some((round) => round.state !== "locked")) {
      throw new DomainError("ARCHIVE_ROUND_NOT_LOCKED", "Lock every competition round before archiving.");
    }
    const corrections = await listUnsettledCorrectionsForActivity(trx, activity.id);
    if (corrections.length > 0) {
      throw new DomainError("ARCHIVE_CORRECTION_OPEN", "Finish every score correction before archiving.");
    }
  }
  if (activity.enabledCapabilities.includes("grouping")) {
    const stages = await listGroupingStages(trx, activity.id);
    if (stages.some((stage) => stage.status !== "frozen" && stage.status !== "cancelled")) {
      throw new DomainError(
        "ARCHIVE_GROUPING_NOT_FROZEN",
        "Freeze or cancel every grouping stage before archiving.",
      );
    }
  }
  if (activity.enabledCapabilities.includes("voting")) {
    const voteSessions = await listVoteSessionsForActivity(trx, activity.id);
    if (voteSessions.some((session) => session.status !== "closed")) {
      throw new DomainError("ARCHIVE_VOTE_SESSION_OPEN", "Close every vote session before archiving.");
    }
  }
}

export interface ArchiveActivityInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly expectedRevision: number;
  readonly note: string;
}

export interface ArchiveActivityResult {
  readonly package: StoredArchivePackage;
  readonly summary: ArchiveSummary;
}

export async function archiveActivity(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: ArchiveActivityInput,
): Promise<CommandOutcome<ArchiveActivityResult>> {
  const actor = runtimeActor(deps);
  const storage = requireStorage(deps);
  const note = input.note.trim();
  if (!note) throw new DomainError("INVALID_INPUT", "An archive note is required.");
  let written: StoredArchiveFile | null = null;
  let intentId: string | null = null;
  try {
    requirePermission(actor, "archive.manage");
    const outcome = await executeCommand(db, {
      commandId: input.commandId,
      activityId: input.activityId,
      capability: "archive",
      commandType: "archive.activity.archive",
      actor,
      payload: { expectedRevision: input.expectedRevision, note },
    }, async (trx) => {
      requirePermission(actor, "archive.manage");
      const activity = await getActivityForUpdate(trx, input.activityId);
      if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
      requireCapability(activity, "archive");
      if (activity.status === "archived") {
        throw new DomainError("ACTIVITY_ARCHIVED", "The activity is already archived.");
      }
      if (activity.revision !== input.expectedRevision) {
        throw new DomainError("STALE_REVISION", "The activity changed since it was read.");
      }
      if (activity.status !== "closed") {
        throw new DomainError("INVALID_TRANSITION", "Only a closed activity can be archived.");
      }
      const sessions = await listSessionRecords(trx, activity.id);
      await requireArchiveClosure(trx, activity, sessions);

      const publicCodeRow = await trx.selectFrom("activity")
        .select("public_code")
        .where("id", "=", activity.id)
        .executeTakeFirst();
      const version = (await maxArchiveVersion(trx, activity.id)) + 1;
      const archivedAt = deps.now();
      const packageId = idFromCommand("archive", input.commandId);
      const releases: readonly StoredResultRelease[] = await listResultReleases(trx, activity.id);
      const stageResults: readonly StoredStageResult[] = await listStageResults(trx, activity.id);
      const events: RuntimeEvent[] = [];
      let eventCursor = 0;
      const eventPageSize = 10_000;
      for (;;) {
        const page = await readEventsSince(trx, {
          activityId: activity.id,
          after: eventCursor,
          limit: eventPageSize,
          mode: "formal",
        });
        events.push(...page);
        if (page.length < eventPageSize) break;
        const nextCursor = page.at(-1)?.sequence;
        if (nextCursor === undefined || nextCursor <= eventCursor) {
          throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The event history did not advance while archiving.");
        }
        eventCursor = nextCursor;
      }
      const groupingStages = activity.enabledCapabilities.includes("grouping")
        ? await listGroupingStages(trx, activity.id)
        : [];
      const groupingGroups = await listGroupingGroups(
        trx,
        groupingStages.map((stage) => stage.id),
      );
      const groupingMembers = (
        await Promise.all(
          groupingStages.map((stage) => listCurrentGroupingMemberships(trx, stage.id)),
        )
      ).flat();
      const publicProfile = await findActivityPublicProfile(trx, activity.id);
      const built = await buildArchivePackage({
        packageId,
        version,
        publicProfile,
        activity: {
          id: activity.id,
          publicCode: publicCodeRow?.public_code ?? activity.id,
          title: activity.title,
          enabledCapabilities: activity.enabledCapabilities,
          activeDefinitionVersion: activity.activeDefinitionVersion,
        },
        releases,
        stageResults,
        sessions,
        events,
        grouping: {
          stages: groupingStages.map((stage) => ({
            stageKey: stage.stageKey,
            name: stage.name,
            status: stage.status,
            rosterSource: stage.rosterSource,
            materialWindow: stage.materialWindow,
            groups: groupingGroups
              .filter((group) => group.stageId === stage.id && group.isActive)
              .map((group) => ({
                order: group.groupOrder,
                name: group.name,
                active: group.isActive,
                participantIds: groupingMembers
                  .filter((member) => member.groupId === group.id)
                  .map((member) => member.participantId),
              })),
          })),
        },
        archivedAt,
        archivedBy: actor.actorId,
      });
      // Commit the intent outside the command transaction so a crash after
      // the object write leaves a reclaimable row instead of a silent orphan.
      const archiveKey = `${activity.id}/v${version}.zip`;
      // Serialize with the GC: while this transaction is alive the sweeper
      // cannot delete a zip that is about to become referenced.
      await sql`select pg_advisory_xact_lock(hashtextextended(${archiveKey}, 0))`.execute(trx);
      intentId = `archive-orphan-${randomUUID()}`;
      await insertArchiveOrphan(db, {
        id: intentId,
        activityId: activity.id,
        storageKey: archiveKey,
        // Fresh timestamp: the build above can take longer than the GC
        // retention, and the intent must not be born expired.
        createdAt: deps.now(),
      });
      written = await storage.put(archiveKey, built.bytes);
      await demoteCurrentArchivePackages(trx, activity.id);
      const stored: StoredArchivePackage = {
        id: packageId,
        activityId: activity.id,
        version,
        key: written.key,
        sizeBytes: written.size,
        sha256: written.sha256,
        manifest: built.manifest,
        summary: built.summary,
        note,
        sealedAt: archivedAt,
        sealedBy: actor.actorId,
        isCurrent: true,
      };
      await insertArchivePackage(trx, stored);
      const next = archiveActivityDomain(activity, activity.revision);
      const saved = await updateActivity(trx, next, activity.revision);
      await appendEngineEvent(trx, deps, {
        type: "ArchivePackaged",
        activityId: saved.id,
        aggregateType: "archive_package",
        aggregateId: stored.id,
        revision: stored.version,
        capability: "archive",
        payload: {
          packageId: stored.id,
          version: stored.version,
          sha256: stored.sha256,
          sizeBytes: stored.sizeBytes,
          artifactCount: stored.manifest.artifacts.length,
        },
      });
      await appendEngineEvent(trx, deps, {
        type: "ActivityArchived",
        activityId: saved.id,
        aggregateType: "activity",
        aggregateId: saved.id,
        revision: saved.revision,
        payload: { activityId: saved.id, packageId: stored.id },
      });
      return { body: { package: stored, summary: built.summary }, status: 201 };
    });
    if (intentId !== null) await deleteArchiveOrphan(db, intentId).catch(() => undefined);
    return outcome;
  } catch (error) {
    const cleanup = written as StoredArchiveFile | null;
    let keepIntent = false;
    if (cleanup !== null) {
      const referenced = await isArchiveKeyReferenced(db, cleanup.key).catch(() => undefined);
      if (referenced === undefined) {
        keepIntent = true;
      } else if (!referenced) {
        try {
          await storage.remove(cleanup.key);
        } catch {
          keepIntent = true;
        }
      }
    }
    if (!keepIntent && intentId !== null) {
      await deleteArchiveOrphan(db, intentId).catch(() => undefined);
    }
    throw error;
  }
}

export interface UnarchiveActivityInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly expectedRevision: number;
  readonly note: string;
}

export interface UnarchiveActivityResult {
  readonly activity: Activity;
  readonly demotedPackageId: string | null;
}

export async function unarchiveActivity(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: UnarchiveActivityInput,
): Promise<CommandOutcome<UnarchiveActivityResult>> {
  const actor = runtimeActor(deps);
  const note = input.note.trim();
  if (!note) throw new DomainError("INVALID_INPUT", "An unarchive note is required.");
  requirePermission(actor, "archive.manage");
  return executeCommand(db, {
    commandId: input.commandId,
    activityId: input.activityId,
    capability: "archive",
    commandType: "archive.activity.unarchive",
    actor,
    payload: { expectedRevision: input.expectedRevision, note },
  }, async (trx) => {
    requirePermission(actor, "archive.manage");
    const activity = await getActivityForUpdate(trx, input.activityId);
    if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
    requireCapability(activity, "archive");
    if (activity.revision !== input.expectedRevision) {
      throw new DomainError("STALE_REVISION", "The activity changed since it was read.");
    }
    if (activity.status !== "archived") {
      throw new DomainError("INVALID_TRANSITION", "Only an archived activity can be unarchived.");
    }
    const current = await getCurrentArchivePackage(trx, activity.id);
    if (current !== null) await demoteCurrentArchivePackages(trx, activity.id);
    const next = unarchiveActivityDomain(activity, activity.revision);
    const saved = await updateActivity(trx, next, activity.revision);
    await appendEngineEvent(trx, deps, {
      type: "ActivityUnarchived",
      activityId: saved.id,
      aggregateType: "activity",
      aggregateId: saved.id,
      revision: saved.revision,
      payload: { activityId: saved.id, demotedPackageId: current?.id ?? null, note },
    });
    return { body: { activity: saved, demotedPackageId: current?.id ?? null } };
  });
}

export interface ArchiveState {
  readonly activity: { readonly id: string; readonly title: string; readonly status: string };
  readonly packages: readonly Omit<StoredArchivePackage, "key">[];
}

export async function getArchiveState(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string },
): Promise<ArchiveState> {
  requirePermission(runtimeActor(deps), "archive.manage");
  const activity = await db.selectFrom("activity")
    .select(["id", "title", "status"])
    .where("id", "=", input.activityId)
    .executeTakeFirst();
  if (activity === undefined) throw new DomainError("NOT_FOUND", "The activity was not found.");
  const packages = await listArchivePackages(db, input.activityId);
  return {
    activity: { id: activity.id, title: activity.title, status: activity.status },
    packages: packages.map((item) => ({
      id: item.id,
      activityId: item.activityId,
      version: item.version,
      sizeBytes: item.sizeBytes,
      sha256: item.sha256,
      manifest: item.manifest,
      summary: item.summary,
      note: item.note,
      sealedAt: item.sealedAt,
      sealedBy: item.sealedBy,
      isCurrent: item.isCurrent,
    })),
  };
}

export interface ArchiveFile {
  readonly stream: import("node:stream").Readable;
  readonly size: number;
  readonly filename: string;
}

async function digestStream(stream: import("node:stream").Readable): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of stream) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function requireArchivePackage(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly version?: number },
): Promise<{ readonly storage: ReturnType<typeof requireStorage>; readonly stored: StoredArchivePackage }> {
  requirePermission(runtimeActor(deps), "archive.manage");
  const storage = requireStorage(deps);
  const stored = input.version === undefined
    ? await getCurrentArchivePackage(db, input.activityId)
    : await getArchivePackage(db, input.activityId, input.version);
  if (stored === null) throw new DomainError("ARCHIVE_NOT_FOUND", "The archive package was not found.");
  return { storage, stored };
}

/**
 * Size and filename only. The HTTP layer can size a Range request without
 * opening, let alone hashing, the whole package.
 */
export async function statArchiveFile(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: { readonly activityId: string; readonly version?: number },
): Promise<{ readonly size: number; readonly version: number; readonly filename: string }> {
  const { storage, stored } = await requireArchivePackage(db, deps, input);
  try {
    const info = await storage.stat(stored.key);
    if (info.size !== stored.sizeBytes) {
      throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The archive package failed its integrity check.");
    }
    return {
      size: info.size,
      version: stored.version,
      filename: `archive-${input.activityId}-v${stored.version}.zip`,
    };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The archive package file is missing or unreadable.");
  }
}

export async function readArchiveFile(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: {
    readonly activityId: string;
    readonly version?: number;
    readonly range?: { readonly start: number; readonly end: number };
  },
): Promise<ArchiveFile> {
  const { storage, stored } = await requireArchivePackage(db, deps, input);
  try {
    const info = await storage.stat(stored.key);
    if (info.size !== stored.sizeBytes) {
      throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The archive package failed its integrity check.");
    }
    // A range read serves partial bytes, which cannot be hashed as a whole;
    // the sealed package is immutable and its size was just checked. Full
    // downloads still verify the stored SHA-256 before any byte is sent.
    if (input.range === undefined) {
      const digest = await digestStream((await storage.readStream(stored.key)).stream);
      if (digest !== stored.sha256) {
        throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The archive package failed its integrity check.");
      }
    }
    const { stream } = await storage.readStream(stored.key, input.range);
    return {
      stream,
      size: info.size,
      filename: `archive-${input.activityId}-v${stored.version}.zip`,
    };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new DomainError("ARCHIVE_INTEGRITY_FAILED", "The archive package file is missing or unreadable.");
  }
}

export interface ArchiveOrphanSweepResult {
  readonly removed: number;
  readonly failed: number;
}

/**
 * Reclaims archive zips whose command never committed. A key referenced by a
 * committed archive_package is never removed; only its intent row is retired.
 */
export async function sweepArchiveOrphans(
  db: Kysely<Database>,
  storage: ArchiveStorage,
  options: { readonly retentionMs?: number; readonly limit?: number; readonly now?: Date } = {},
): Promise<ArchiveOrphanSweepResult> {
  const retentionMs = Math.max(options.retentionMs ?? 60 * 60_000, 0);
  const dueBefore = new Date((options.now ?? new Date()).getTime() - retentionMs);
  const rows = await listArchiveOrphansDue(
    db,
    dueBefore,
    Math.min(Math.max(options.limit ?? 100, 1), 500),
  );
  return db.transaction().execute(async (trx) => {
    let removed = 0;
    let failed = 0;
    for (const row of rows) {
      // The archive command holds this lock from before the object write until
      // commit; after it commits the key is referenced and must be kept.
      await sql`select pg_advisory_xact_lock(hashtextextended(${row.storageKey}, 0))`.execute(trx);
      if (await isArchiveKeyReferenced(trx, row.storageKey)) {
        await deleteArchiveOrphan(trx, row.id).catch(() => undefined);
        continue;
      }
      try {
        await storage.remove(row.storageKey);
        await deleteArchiveOrphan(trx, row.id);
        removed += 1;
      } catch (error) {
        await recordArchiveOrphanFailure(
          trx,
          row.id,
          error instanceof Error ? error.message : String(error),
        );
        failed += 1;
      }
    }
    return { removed, failed };
  });
}
