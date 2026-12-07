import type {
  Database,
  StoredActivitySummary,
  StoredMaterial,
  StoredRegistration,
  StoredRoster,
} from "@artflow-plus/db";
import {
  findReleaseByQuestionnaireHash,
  getActivityByPublicCode,
  getActivitySummary,
  getNewestScheduleRelease,
  getRegistration,
  getRelease,
  getRegistrationByParticipants,
  getRoster,
  listActivities,
  listActivitiesPage,
  listApprovedRegistrations,
  listMaterialsForRegistration,
  listRegistrations,
} from "@artflow-plus/db";
import { canActFor, DomainError, hasPermission } from "@artflow-plus/domain";
import type {
  CompiledQuestionnaireArtifact,
  QuestionnaireFileSlot,
} from "@artflow-plus/domain";
import type { Kysely } from "kysely";

import { runtimeActor, type RuntimeDeps } from "./deps.js";

/** Public pages render a bounded sample; the organizer list remains complete. */
export const PUBLIC_PARTICIPANT_LIMIT = 500;

export interface PublicActivity {
  readonly id: string;
  readonly publicCode: string;
  readonly title: string;
  readonly status: string;
  readonly registrationEnabled: boolean;
  readonly registrationOpen: boolean;
}

export interface RegistrationMaterialDto {
  readonly id: string;
  readonly questionKey: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly status: string;
  readonly contentReady: boolean;
  readonly revision: number;
}

export interface RegistrationFormDto {
  readonly activity: {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly publicCode: string;
  };
  readonly registration: {
    readonly id: string;
    readonly participantId: string;
    readonly status: string;
    readonly revision: number;
    readonly answers: Readonly<Record<string, unknown>>;
    readonly questionnaireVersion: string;
    readonly questionnaireHash: string;
    readonly reviewNote?: string;
  };
  readonly questionnaire: {
    readonly version: string;
    readonly questions: CompiledQuestionnaireArtifact["questions"];
    readonly fileSlots: readonly (QuestionnaireFileSlot & { readonly key: string })[];
  };
  readonly materials: readonly RegistrationMaterialDto[];
}

function requireAny(actor: Parameters<typeof hasPermission>[0], permissions: readonly string[]): void {
  if (!permissions.some((permission) => hasPermission(actor, permission))) {
    throw new DomainError("FORBIDDEN", `One of ${permissions.join(", ")} is required.`);
  }
}

export async function getPublicActivity(
  db: Kysely<Database>,
  publicCode: string,
): Promise<PublicActivity | null> {
  const activity = await getActivityByPublicCode(db, publicCode);
  if (activity === null) return null;
  const release = activity.status === "active"
    ? await getRelease(db, activity.id, activity.activeDefinitionVersion)
    : null;
  // The registration capability has its own lifecycle; Activity.status alone
  // must not reopen a closed registration after adoption.
  const registrationArtifact = release?.capabilities.registration?.ok === true
    ? release.capabilities.registration.artifact as { lifecycle?: string }
    : undefined;
  // A release written before the lifecycle existed behaves as open.
  const registrationLifecycle = registrationArtifact?.lifecycle ?? "open";
  const roster = release === null ? null : await getRoster(db, activity.id);
  const registrationEnabled = ["registration", "questionnaire", "materials"].every((capability) =>
    activity.enabledCapabilities.includes(capability));
  const registrationOpen = activity.status === "active" &&
    registrationEnabled &&
    release !== null &&
    registrationLifecycle === "open" &&
    roster?.status !== "final" &&
    release.capabilities.questionnaire?.ok === true &&
    release.capabilities.materials?.ok === true;
  return {
    id: activity.id,
    publicCode: activity.publicCode,
    title: activity.title,
    status: activity.status,
    registrationEnabled,
    registrationOpen,
  };
}

export async function listActivitiesForReview(
  db: Kysely<Database>,
  deps: RuntimeDeps,
): Promise<readonly StoredActivitySummary[]> {
  // The Ops surface is wider than registration review: ticketing, archive,
  // attendance, tasks and the live surfaces all enter through the same list.
  requireAny(runtimeActor(deps), [
    "registration.review",
    "registration.manage",
    "registration.roster.finalize",
    "studio.manage",
    "competition.manage",
    "judge.manage",
    "competition.score.write",
    "ticket.manage",
    "archive.manage",
    "attendance.manage",
    "tasks.manage",
    "materials.manage",
    "materials.review",
    "voting.manage",
    "result.manage",
    "grouping.manage",
    "resources.manage",
    "schedule.manage",
    "teams.manage",
    "teams.roster.correct",
    "incident.manage",
  ]);
  return listActivities(db);
}

export interface ActivityReviewPage {
  readonly activities: readonly StoredActivitySummary[];
  readonly total: number;
  readonly nextOffset: number | null;
  readonly statusCounts: Readonly<Record<string, number>>;
}

/** Bounded version used by the HTTP list; the full list stays for internal reads. */
export async function listActivitiesForReviewPage(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  options: {
    readonly limit: number;
    readonly offset: number;
    readonly search?: string;
    readonly status?: "draft" | "active" | "closed" | "archived";
  },
): Promise<ActivityReviewPage> {
  requireAny(runtimeActor(deps), [
    "registration.review",
    "registration.manage",
    "registration.roster.finalize",
    "studio.manage",
    "competition.manage",
    "judge.manage",
    "competition.score.write",
    "ticket.manage",
    "archive.manage",
    "attendance.manage",
    "tasks.manage",
    "materials.manage",
    "materials.review",
    "voting.manage",
    "result.manage",
    "grouping.manage",
    "resources.manage",
    "schedule.manage",
    "teams.manage",
    "teams.roster.correct",
    "incident.manage",
  ]);
  const limit = Math.min(Math.max(options.limit, 1), 500);
  const offset = Math.max(options.offset, 0);
  const page = await listActivitiesPage(db, {
    limit,
    offset,
    ...(options.search === undefined ? {} : { search: options.search }),
    ...(options.status === undefined ? {} : { status: options.status }),
  });
  const next = offset + page.activities.length;
  return {
    activities: page.activities,
    total: page.total,
    nextOffset: next < page.total ? next : null,
    statusCounts: page.statusCounts,
  };
}

export async function getMyRegistration(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  activityId: string,
): Promise<StoredRegistration | null> {
  const actor = runtimeActor(deps);
  return getRegistrationByParticipants(db, activityId, [actor.actorId]);
}

function materialDto(material: StoredMaterial): RegistrationMaterialDto {
  return {
    id: material.id,
    questionKey: material.questionKey,
    originalName: material.originalName,
    contentType: material.contentType,
    byteLength: material.byteLength,
    status: material.status,
    contentReady: material.contentReady === true,
    revision: material.revision,
  };
}

export async function getRegistrationDetail(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  activityId: string,
  registrationId: string,
): Promise<RegistrationFormDto> {
  const actor = runtimeActor(deps);
  const registration = await getRegistration(db, registrationId);
  if (registration === null || registration.activityId !== activityId) {
    throw new DomainError("NOT_FOUND", "The registration was not found.");
  }
  const allowed =
    canActFor(actor, registration.participantId, "registration.manage") ||
    hasPermission(actor, "registration.review");
  if (!allowed) throw new DomainError("FORBIDDEN", "The actor cannot read this registration.");
  const activity = await getActivitySummary(db, activityId);
  if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
  const release = await findReleaseByQuestionnaireHash(db, activityId, registration.questionnaireHash);
  if (release === null) {
    throw new DomainError("VERSION_NOT_RELEASED", "The registration questionnaire snapshot is no longer available.");
  }
  const plan = release.capabilities.questionnaire;
  if (plan === undefined || plan.ok !== true) {
    throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", "The release has no questionnaire snapshot.");
  }
  const questionnaire = plan.artifact as CompiledQuestionnaireArtifact;
  const materials = await listMaterialsForRegistration(db, registrationId);
  return {
    activity: {
      id: activity.id,
      title: activity.title,
      status: activity.status,
      publicCode: activity.publicCode,
    },
    registration: {
      id: registration.id,
      participantId: registration.participantId,
      status: registration.status,
      revision: registration.revision,
      answers: registration.answers,
      questionnaireVersion: registration.questionnaireVersion,
      questionnaireHash: registration.questionnaireHash,
      ...(registration.reviewNote === undefined ? {} : { reviewNote: registration.reviewNote }),
    },
    questionnaire: {
      version: questionnaire.version,
      questions: questionnaire.questions,
      fileSlots: questionnaire.fileSlots,
    },
    materials: materials.map(materialDto),
  };
}

export async function listRegistrationsForReview(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  activityId: string,
): Promise<readonly StoredRegistration[]> {
  requireAny(runtimeActor(deps), ["registration.review", "registration.manage"]);
  return listRegistrations(db, activityId);
}

export interface PublicProgramEntry {
  readonly order: number;
  readonly participantId: string;
  readonly name: string;
  readonly song: string;
  readonly note: string;
  readonly startsAt: string | null;
}

export interface PublicProgram {
  readonly activity: { readonly publicCode: string; readonly title: string };
  readonly entries: readonly PublicProgramEntry[];
}

function programAnswer(answers: Readonly<Record<string, unknown>>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = answers[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

/** Read-only program; only a formal, non-revoked Schedule Release is public. */
export async function getPublicProgram(
  db: Kysely<Database>,
  publicCode: string,
): Promise<PublicProgram | null> {
  const activity = await getActivityByPublicCode(db, publicCode);
  if (activity === null || (activity.status !== "active" && activity.status !== "closed")) {
    return null;
  }
  const newest = await getNewestScheduleRelease(db, publicCode);
  if (newest !== null) {
    // Fail closed on the newest release: revoking it takes the public program
    // offline instead of falling back to an older lineup or the raw roster.
    if (newest.release.revokedAt !== null) return null;
    return {
      activity: { publicCode: newest.publicCode, title: newest.activityTitle },
      entries: newest.release.snapshot.entries.map((entry) => ({
        order: entry.order,
        participantId: entry.participantId ?? `schedule-${entry.order}`,
        name: entry.title,
        song: entry.slotLabel,
        note: entry.note,
        startsAt: entry.startsAt ?? null,
      })),
    };
  }
  // Nothing is public until a formal schedule release exists. Raw registration
  // answers (including staff-only notes) are not a public program, and the
  // participant-directory toggle does not govern this read path. Returning
  // null makes the public route 404 so every UI shows "not published".
  return null;
}

export interface PublicParticipant {
  readonly name: string;
  readonly program: string;
}

/** Public participant directory; approved registrations only, no contact data. */
export async function getPublicParticipants(
  db: Kysely<Database>,
  publicCode: string,
): Promise<readonly PublicParticipant[] | null> {
  const activity = await getActivityByPublicCode(db, publicCode);
  if (activity === null || (activity.status !== "active" && activity.status !== "closed")) {
    return null;
  }
  const registrations = await listApprovedRegistrations(db, activity.id, PUBLIC_PARTICIPANT_LIMIT);
  return registrations.map((registration) => ({
    name: programAnswer(registration.answers, ["name", "displayName", "title"]) || "选手",
    program: programAnswer(registration.answers, ["song", "program", "program_name"]),
  }));
}

export async function getRosterForReview(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  activityId: string,
): Promise<StoredRoster> {
  requireAny(runtimeActor(deps), ["registration.review", "registration.roster.finalize"]);
  return getRoster(db, activityId);
}
