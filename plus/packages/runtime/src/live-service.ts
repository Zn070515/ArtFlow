import type {
  Database,
  SessionRecord,
  StoredJudgeEntrySeat,
  StoredJudgeSeat,
  StoredPanelSnapshot,
  StoredPerformance,
  StoredRankingSnapshot,
  StoredRound,
  StoredScoreFact,
} from "@artflow-plus/db";
import {
  countCurrentScoreFactsForPerformances,
  findRunningSessionByScope,
  getActivitySummary,
  getCurrentRankingSnapshot,
  getJudgeSeatByPanelAndJudge,
  getJudgeSeatGrant,
  getPanel,
  getRegistrationByParticipant,
  getRelease,
  getRound,
  listApprovedParticipantIds,
  listCurrentPanelMembersBySeatKey,
  listCurrentScoreFactsForJudge,
  listJudgeSeatsForPanel,
  listPanelMembers,
  listRegistrations,
  listRoundPerformances,
  listRoundsForActivity,
  listSessionRecords,
  scoreContextKey,
} from "@artflow-plus/db";
import type {
  CompiledCompetitionArtifact,
  CompetitionRubricDefinition,
  CompetitionRoundDefinition,
  ExecutionMode,
} from "@artflow-plus/domain";
import { DomainError, hasPermission } from "@artflow-plus/domain";
import type { Kysely } from "kysely";

import { runtimeActor, type RuntimeDeps } from "./deps.js";
import { authenticateJudgeSession } from "./ticket-service.js";

export interface LivePerformance extends StoredPerformance {
  readonly scoreCount: number;
  readonly expectedJudges: number;
}

export interface LiveSeat extends StoredJudgeSeat {
  readonly seatKey: string;
}

export interface LiveRoundState {
  readonly config: CompetitionRoundDefinition;
  readonly round: StoredRound | null;
  readonly panel: StoredPanelSnapshot | null;
  readonly seats: readonly LiveSeat[];
  readonly performances: readonly LivePerformance[];
  readonly ranking: StoredRankingSnapshot | null;
}

export interface LiveState {
  readonly activity: {
    readonly id: string;
    readonly publicCode: string;
    readonly title: string;
    readonly status: string;
    readonly revision: number;
    readonly enabledCapabilities: readonly string[];
    readonly activeDefinitionVersion: number;
  };
  readonly config: CompiledCompetitionArtifact;
  readonly session: SessionRecord | null;
  readonly rounds: readonly LiveRoundState[];
  readonly participantIds: readonly string[];
  /** Human-readable labels from the approved registration answers. */
  readonly participantNames: Readonly<Record<string, string>>;
}

const EMPTY_COMPETITION: CompiledCompetitionArtifact = {
  order: [],
  nodes: [],
  edges: [],
  rounds: [],
  rubric: { criteria: [] },
  tiePolicy: "review",
};

function requireLiveAccess(
  actor: Parameters<typeof hasPermission>[0],
  enabledCapabilities: readonly string[],
): void {
  if (enabledCapabilities.includes("competition")) {
    if (
      hasPermission(actor, "competition.manage") ||
      hasPermission(actor, "judge.manage") ||
      hasPermission(actor, "competition.score.write")
    ) return;
    throw new DomainError(
      "FORBIDDEN",
      "One of competition.manage, judge.manage, or competition.score.write is required.",
    );
  }
  if (
    hasPermission(actor, "schedule.manage") ||
    hasPermission(actor, "incident.manage") ||
    hasPermission(actor, "attendance.manage") ||
    hasPermission(actor, "tasks.manage")
  ) return;
  throw new DomainError(
    "FORBIDDEN",
    "One of schedule.manage, incident.manage, attendance.manage, or tasks.manage is required.",
  );
}

export async function getLiveState(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  activityId: string,
): Promise<LiveState> {
  const actor = runtimeActor(deps);
  const activity = await getActivitySummary(db, activityId);
  if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
  requireLiveAccess(actor, activity.enabledCapabilities);
  const release = await getRelease(db, activityId, activity.activeDefinitionVersion);
  if (release === null) throw new DomainError("VERSION_NOT_RELEASED", "The activity has no released definition.");
  const plan = release.capabilities.competition;
  if (plan === undefined || plan.ok !== true) {
    if (activity.enabledCapabilities.includes("competition")) {
      throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", "The release has no competition snapshot.");
    }
  }
  const config = plan !== undefined && plan.ok === true
    ? (plan.artifact as CompiledCompetitionArtifact)
    : EMPTY_COMPETITION;
  const session = await findRunningSessionByScope(db, activityId, "judging");
  // After a session closes, the round, scores and ranking still belong to that
  // session's mode. Falling back to "formal" would hide a rehearsal's locked
  // ranking and make the round look unresolved.
  const closedSessions = session === null ? await listSessionRecords(db, activityId) : [];
  const judgingSessions = closedSessions.filter((item) => item.scope === "judging");
  const latestJudging = session ?? judgingSessions[judgingSessions.length - 1] ?? null;
  const mode = latestJudging?.mode ?? "formal";
  const roundRows = await listRoundsForActivity(db, activityId);
  const rounds: LiveRoundState[] = [];

  for (const roundConfig of config.rounds) {
    const round = roundRows.find((candidate) => candidate.roundKey === roundConfig.key) ?? null;
    const panel = round?.currentPanelId === null || round === null
      ? null
      : await getPanel(db, round.currentPanelId);
    const seatRows = panel === null ? [] : await listJudgeSeatsForPanel(db, panel.id);
    const panelMembers = panel === null ? [] : await listPanelMembers(db, panel.id);
    const seatKeyByJudge = new Map(panelMembers.map((member) => [member.judgeId, member.seatKey]));
    const seats: LiveSeat[] = seatRows.map((seat) => ({
      ...seat,
      seatKey: seatKeyByJudge.get(seat.judgeId) ?? "",
    }));
    const performances = round === null ? [] : await listRoundPerformances(db, round.id);
    const scoreCounts = panel === null
      ? new Map<string, number>()
      : await countCurrentScoreFactsForPerformances(db, {
          performances: performances.map((performance) => ({
            id: performance.id,
            contextVersion: performance.contextVersion,
          })),
          panelSnapshotId: panel.id,
          mode,
        });
    const livePerformances: LivePerformance[] = performances.map((performance) => ({
      ...performance,
      scoreCount: scoreCounts.get(scoreContextKey(performance.id, performance.contextVersion)) ?? 0,
      expectedJudges: panel?.expectedJudges ?? roundConfig.judgeCount,
    }));
    rounds.push({
      config: roundConfig,
      round,
      panel,
      seats,
      performances: livePerformances,
      ranking: round === null ? null : await getCurrentRankingSnapshot(db, round.id, mode),
    });
  }

  const participantIds = await listApprovedParticipantIds(db, activityId);
  const approvedRegistrations = (await listRegistrations(db, activityId))
    .filter((registration) => registration.status === "approved");
  const displayName = (answers: Readonly<Record<string, unknown>>, fallback: string): string => {
    for (const key of ["name", "displayName", "title", "program"]) {
      const value = answers[key];
      if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
    return fallback;
  };
  const participantNames = Object.fromEntries(
    approvedRegistrations.map((registration) => [
      registration.participantId,
      displayName(registration.answers, registration.participantId),
    ]),
  );

  return {
    activity: {
      id: activity.id,
      publicCode: activity.publicCode,
      title: activity.title,
      status: activity.status,
      revision: activity.revision,
      enabledCapabilities: activity.enabledCapabilities,
      activeDefinitionVersion: activity.activeDefinitionVersion,
    },
    config,
    session,
    rounds,
    participantIds,
    participantNames,
  };
}

export interface JudgeSeatSummary {
  readonly seatKey: string;
  readonly state: StoredJudgeEntrySeat["state"];
  readonly judgeId: string | null;
}

/** The identifiers a judge needs to submit one score fact for the open performance. */
export interface JudgeScoringTarget {
  readonly seatId: string;
  readonly judgeId: string;
  readonly panelSnapshotId: string;
  readonly roundId: string;
  readonly roundKey: string;
  readonly performanceId: string;
  readonly contextVersion: number;
}

export interface JudgePerformance extends StoredPerformance {
  readonly contestantName: string;
}

export interface JudgeContext {
  readonly activity: { readonly id: string; readonly title: string; readonly publicCode: string };
  readonly seat: JudgeSeatSummary;
  readonly panel: StoredPanelSnapshot | null;
  readonly round: StoredRound | null;
  readonly performance: JudgePerformance | null;
  readonly scoring: JudgeScoringTarget | null;
  readonly rubric: CompetitionRubricDefinition | null;
  readonly mode: ExecutionMode;
  readonly existingScore: StoredScoreFact | null;
}

function participantDisplayName(answers: unknown, fallback: string): string {
  if (typeof answers !== "object" || answers === null) return fallback;
  const record = answers as Record<string, unknown>;
  for (const key of ["name", "displayName", "title", "负责人"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return fallback;
}

interface ResolvedJudgePanel {
  readonly panel: StoredPanelSnapshot;
  readonly round: StoredRound;
  readonly performance: StoredPerformance | null;
  readonly judgeId: string;
}

/**
 * A judge session owns an entry seat (judge_seat_grant), not a competition
 * seat. The entry seat's key maps it to the member of the current panel; the
 * round with an open performance wins when several rounds share the key.
 */
async function resolveJudgePanel(
  db: Kysely<Database>,
  activityId: string,
  seatKey: string,
): Promise<ResolvedJudgePanel | null> {
  const members = await listCurrentPanelMembersBySeatKey(db, activityId, seatKey);
  let fallback: ResolvedJudgePanel | null = null;
  for (const member of members) {
    const panel = await getPanel(db, member.panelId);
    if (panel === null || !panel.current) continue;
    const round = await getRound(db, member.roundId);
    if (round === null) continue;
    const performances = await listRoundPerformances(db, round.id);
    const performance = performances.find((candidate) => candidate.state === "open") ?? null;
    const resolved: ResolvedJudgePanel = { panel, round, performance, judgeId: member.judgeId };
    if (performance !== null) return resolved;
    fallback ??= resolved;
  }
  return fallback;
}

export async function getJudgeContext(
  db: Kysely<Database>,
  judgeToken: string,
): Promise<JudgeContext> {
  const session = await authenticateJudgeSession(db, judgeToken);
  const grant = await getJudgeSeatGrant(db, session.seatId);
  if (grant === null || grant.activityId !== session.activityId) {
    throw new DomainError("UNAUTHENTICATED", "The judge seat is no longer available.");
  }
  const activity = await getActivitySummary(db, session.activityId);
  if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
  const release = await getRelease(db, session.activityId, activity.activeDefinitionVersion);
  const plan = release?.capabilities.competition;
  const artifact = plan !== undefined && plan.ok === true
    ? (plan.artifact as CompiledCompetitionArtifact)
    : null;
  const running = await findRunningSessionByScope(db, session.activityId, "judging");
  const mode = running?.mode ?? "formal";
  const resolved = await resolveJudgePanel(db, session.activityId, grant.seatKey);
  const seat: JudgeSeatSummary = {
    seatKey: grant.seatKey,
    state: grant.state,
    judgeId: resolved?.judgeId ?? null,
  };
  const base = {
    activity: { id: activity.id, title: activity.title, publicCode: activity.publicCode },
    seat,
    rubric: artifact?.rubric ?? null,
    mode,
  };
  if (resolved === null) {
    return { ...base, panel: null, round: null, performance: null, scoring: null, existingScore: null };
  }
  const scoringSeat = await getJudgeSeatByPanelAndJudge(db, resolved.panel.id, resolved.judgeId);
  const performance = resolved.performance;
  const registration = performance === null
    ? null
    : await getRegistrationByParticipant(db, session.activityId, performance.contestantId);
  const performanceView: JudgePerformance | null = performance === null
    ? null
    : {
        ...performance,
        contestantName: participantDisplayName(registration?.answers, "选手"),
      };
  const scores = await listCurrentScoreFactsForJudge(db, resolved.round.id, resolved.judgeId, mode);
  const existingScore = performance === null
    ? null
    : scores.find((score) => score.contestantId === performance.contestantId) ?? null;
  const scoring: JudgeScoringTarget | null =
    performance === null || scoringSeat === null || scoringSeat.state !== "assigned"
      ? null
      : {
          seatId: scoringSeat.id,
          judgeId: resolved.judgeId,
          panelSnapshotId: resolved.panel.id,
          roundId: resolved.round.id,
          roundKey: resolved.round.roundKey,
          performanceId: performance.id,
          contextVersion: performance.contextVersion,
        };
  return {
    ...base,
    panel: resolved.panel,
    round: resolved.round,
    performance: performanceView,
    scoring,
    existingScore,
  };
}
