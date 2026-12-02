import type {
  Database,
  RankingDependency,
  StoredAdvancementDecision,
  StoredPodiumCandidate,
  StoredPodiumSourceRanking,
  StoredRankingSnapshot,
  StoredRound,
} from "@artflow-plus/db";
import {
  getActivityForUpdate,
  getCurrentPanelForUpdate,
  getCurrentRankingSnapshot,
  getLatestAdvancementDecision,
  getLatestPodiumCandidate,
  getPerformanceScoreStateForUpdate,
  getRelease,
  getRoundByKeyForUpdate,
  getRoundForUpdate,
  getVoteSession,
  insertAdvancementDecision,
  insertPodiumCandidate,
  insertRankingSnapshot,
  insertTieDecision,
  listCurrentScoreFacts,
  listRoundPerformances,
  listTieDecisions,
  listVoteOptions,
} from "@artflow-plus/db";
import type {
  ActorContext,
  DecimalValue,
  ExecutionMode,
  RankingResult,
  ScoreRow,
} from "@artflow-plus/domain";
import {
  applyTieDecision,
  averageScore,
  compareScores,
  computeRanking,
  decimalValue,
  DomainError,
  roundRankingComponents,
  rubricScoreMaximum,
  weightedPercentageTotal,
} from "@artflow-plus/domain";
import type {
  CompetitionRankingComponent,
  CompetitionRoundDefinition,
  CompiledCompetitionArtifact,
} from "@artflow-plus/domain";
import type { Kysely } from "kysely";

import { executeCommand, type CommandOutcome } from "./command.js";
import { requireRunningCommandSession } from "./command-scope.js";
import { markConsumedResultsStale } from "./result-consumption.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";
import { appendEngineEvent } from "./events.js";
import { idFromCommand, stableHash } from "./hash.js";
import { requireNoFormalFacts } from "./mode-guard.js";
import { requireCompetitionArtifact, roundConfig } from "./competition-shared.js";
import { getClosedVoteScores } from "./voting-session-service.js";

interface ResolutionActivity {
  readonly id: string;
  readonly status: string;
}

function requireResolutionPermission(actor: ActorContext): void {
  if (!actor.permissions.includes("competition.manage") && !actor.permissions.includes("competition.score.write")) {
    throw new DomainError("FORBIDDEN", "The actor cannot resolve competition results.");
  }
}

function requireRound(round: StoredRound | null, activityId: string): StoredRound {
  if (round === null) throw new DomainError("NOT_FOUND", "The competition round was not found.");
  if (round.activityId !== activityId) throw new DomainError("CROSS_ACTIVITY", "The round belongs to another activity.");
  if (round.state !== "locked") throw new DomainError("PERFORMANCE_SCORE_OPEN", "The round must be locked before resolution.");
  return round;
}

async function ownScoreInput(
  trx: Kysely<Database>,
  activity: ResolutionActivity,
  round: StoredRound,
  mode: ExecutionMode,
): Promise<{ readonly panelId: string; readonly rows: readonly ScoreRow[]; readonly inputFingerprint: string }> {
  const panel = await getCurrentPanelForUpdate(trx, round.id);
  if (panel === null || panel.state !== "active" || !panel.current) throw new DomainError("PANEL_NOT_ACTIVE", "The round has no current active panel.");
  const performances = await listRoundPerformances(trx, round.id);
  if (performances.length === 0) throw new DomainError("NO_PERFORMANCES", "The round has no performances.");
  const states = await Promise.all(performances.map((performance) => getPerformanceScoreStateForUpdate(trx, performance.id)));
  if (states.some((state) => state === null || state.state !== "locked")) {
    throw new DomainError("PERFORMANCE_SCORE_OPEN", "Every performance must be locked before resolution.");
  }
  const facts = await listCurrentScoreFacts(trx, round.id, mode);
  const performancesById = new Map(performances.map((performance) => [performance.id, performance]));
  const factsByPerformance = new Map<string, number>();
  const byContestant = new Map<string, DecimalValue[]>();
  for (const fact of facts) {
    const performance = performancesById.get(fact.performanceId);
    if (performance === undefined || fact.contestantId !== performance.contestantId ||
        fact.panelSnapshotId !== panel.id || fact.contextVersion !== performance.contextVersion) {
      throw new DomainError("STALE_CONTEXT", "A score fact is not bound to the current performance context.");
    }
    factsByPerformance.set(fact.performanceId, (factsByPerformance.get(fact.performanceId) ?? 0) + 1);
    const values = byContestant.get(performance.contestantId) ?? [];
    values.push(fact.total);
    byContestant.set(performance.contestantId, values);
  }
  if (factsByPerformance.size !== performances.length || performances.some((performance) => !factsByPerformance.has(performance.id))) {
    throw new DomainError("SCORE_GATE_OPEN", "Every locked performance needs current score facts.");
  }
  const rows: ScoreRow[] = [];
  for (const [contestantId, values] of byContestant) {
    const sorted = [...values].sort(compareScores);
    const effective = round.scoringMethod === "drop_high_low" && sorted.length >= 3
      ? sorted.slice(1, -1)
      : sorted;
    rows.push({ contestantId, total: averageScore(effective), judgeCount: values.length });
  }
  const inputFingerprint = stableHash({
    activityId: activity.id,
    roundId: round.id,
    sourceScoreVersion: round.scoreVersion,
    panelId: panel.id,
    performances,
    facts,
  });
  return { panelId: panel.id, rows, inputFingerprint };
}

interface ComponentValues {
  readonly component: CompetitionRankingComponent;
  readonly values: ReadonlyMap<string, string>;
  /** The source's own maximum, used to normalize it to a percentage. */
  readonly maximum: string;
  readonly fingerprint: Readonly<Record<string, unknown>>;
  readonly dependency: RankingDependency;
}

async function componentValues(
  trx: Kysely<Database>,
  activity: ResolutionActivity,
  round: StoredRound,
  mode: ExecutionMode,
  own: { readonly panelId: string; readonly rows: readonly ScoreRow[]; readonly inputFingerprint: string },
  component: CompetitionRankingComponent,
  voteSessionId: string | undefined,
  rubricMaximum: string,
  roundDefinitions: ReadonlyMap<string, CompetitionRoundDefinition>,
): Promise<ComponentValues> {
  if (component.source === "own") {
    return {
      component,
      values: new Map(own.rows.map((row) => [row.contestantId, row.total])),
      maximum: rubricMaximum,
      fingerprint: { kind: "own", panelId: own.panelId, pair: own.inputFingerprint },
      dependency: { kind: "own", panelId: own.panelId, inputFingerprint: own.inputFingerprint },
    };
  }
  if (component.source === "round") {
    const roundKey = component.roundKey ?? "";
    const prior = await getRoundByKeyForUpdate(trx, activity.id, roundKey);
    if (prior === null) {
      throw new DomainError("RANKING_ROUND_NOT_RESOLVED", `Round ${roundKey} has not been prepared.`);
    }
    if (prior.releaseVersion !== round.releaseVersion) {
      throw new DomainError(
        "SOURCE_RELEASE_MISMATCH",
        `Round ${roundKey} belongs to a different definition release than this round.`,
      );
    }
    const snapshot = await getCurrentRankingSnapshot(trx, prior.id, mode);
    if (snapshot === null) {
      throw new DomainError("RANKING_ROUND_NOT_RESOLVED", `Round ${roundKey} has no current ranking; resolve it first.`);
    }
    if (snapshot.sourceScoreVersion !== prior.scoreVersion) {
      throw new DomainError("STALE_RESOLUTION_INPUT", `Round ${roundKey} changed after its ranking; resolve it again.`);
    }
    if (snapshot.status !== "ready") {
      throw new DomainError("RANKING_ROUND_TIED", `Round ${roundKey} still has unresolved ties.`);
    }
    if (!(await rankingDependenciesCurrent(trx, snapshot, mode))) {
      throw new DomainError(
        "STALE_RESOLUTION_INPUT",
        `Round ${roundKey} has a stale upstream input; resolve it again before ranking this round.`,
      );
    }
    const priorDefinition = roundDefinitions.get(roundKey);
    if (priorDefinition === undefined) {
      throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", `Round ${roundKey} is missing from the frozen definition.`);
    }
    const priorComponents = roundRankingComponents(priorDefinition);
    const priorIsWeighted = !(priorComponents.length === 1 && priorComponents[0]?.source === "own" && priorComponents[0].weight === 1);
    if (priorIsWeighted && snapshot.dependencies.length === 0) {
      throw new DomainError(
        "STALE_RESOLUTION_INPUT",
        `Round ${roundKey} was ranked before weighted inputs were normalized; resolve it again.`,
      );
    }
    return {
      component,
      values: new Map((snapshot.rows as readonly ScoreRow[]).map((row) => [row.contestantId, row.total])),
      maximum: priorIsWeighted ? "100" : rubricMaximum,
      fingerprint: {
        kind: "round",
        roundId: prior.id,
        revision: snapshot.revision,
        scoreVersion: snapshot.sourceScoreVersion,
        pair: snapshot.inputFingerprint,
      },
      dependency: {
        kind: "round",
        roundId: prior.id,
        revision: snapshot.revision,
        scoreVersion: snapshot.sourceScoreVersion,
        inputFingerprint: snapshot.inputFingerprint,
      },
    };
  }

  if (voteSessionId === undefined || voteSessionId.trim() === "") {
    throw new DomainError(
      "VOTE_SESSION_REQUIRED",
      `Round ${round.roundKey} counts an audience vote; choose a closed vote session before resolving.`,
    );
  }
  const voteSession = await getVoteSession(trx, voteSessionId);
  if (voteSession === null) throw new DomainError("NOT_FOUND", "The voting session was not found.");
  if (voteSession.activityId !== activity.id) {
    throw new DomainError("CROSS_ACTIVITY", "The voting session belongs to another activity.");
  }
  if (voteSession.mode !== mode) {
    throw new DomainError("VOTE_SESSION_MODE", "The voting session belongs to another execution mode.");
  }
  if (voteSession.definitionVersion !== round.releaseVersion) {
    throw new DomainError(
      "SOURCE_RELEASE_MISMATCH",
      "The voting session was opened by a different definition release than this round.",
    );
  }
  if (voteSession.status !== "closed") {
    throw new DomainError("VOTE_SESSION_NOT_OPEN", "Only a closed voting session can be counted.");
  }
  if (voteSession.purpose !== "score_component") {
    throw new DomainError("VOTE_SESSION_PURPOSE", "Only a score-component vote session can be counted toward a round.");
  }
  const tally = await getClosedVoteScores(trx, voteSessionId);
  if (tally.scoreStatus !== "ready" || tally.scoreInputs === undefined) {
    throw new DomainError("VOTE_TALLY_HOLD", "The voting session has no valid ballots yet.");
  }
  const options = await listVoteOptions(trx, voteSessionId);
  const scores = tally.scoreInputs;
  return {
    component,
    values: new Map(
      options.map((option) => [option.candidateId.trim(), scores[option.id] ?? "0"]),
    ),
    maximum: String(voteSession.scoringRule.scale),
    fingerprint: {
      kind: "vote",
      sessionId: voteSession.id,
      revision: voteSession.revision,
      totalBallots: tally.totalBallots,
    },
    dependency: { kind: "vote", sessionId: voteSession.id, totalBallots: tally.totalBallots },
  };
}

async function rankingInput(
  trx: Kysely<Database>,
  activity: ResolutionActivity,
  round: StoredRound,
  mode: ExecutionMode,
  config: CompetitionRoundDefinition,
  artifact: CompiledCompetitionArtifact,
  voteSessionId: string | undefined,
): Promise<{
  readonly panelId: string;
  readonly rows: readonly ScoreRow[];
  readonly inputFingerprint: string;
  readonly dependencies: readonly RankingDependency[];
}> {
  const own = await ownScoreInput(trx, activity, round, mode);
  const components = roundRankingComponents(config);
  if (components.length === 1 && components[0]?.source === "own" && components[0].weight === 1) {
    return {
      ...own,
      dependencies: [{ kind: "own", panelId: own.panelId, inputFingerprint: own.inputFingerprint }],
    };
  }
  const rubricMaximum = rubricScoreMaximum(artifact.rubric);
  const roundDefinitions = new Map(artifact.rounds.map((definition) => [definition.key, definition]));
  const resolved: ComponentValues[] = [];
  for (const component of components) {
    resolved.push(await componentValues(trx, activity, round, mode, own, component, voteSessionId, rubricMaximum, roundDefinitions));
  }
  const rows: ScoreRow[] = own.rows.map((row) => {
    const parts = resolved.map((item) => {
      const value = item.values.get(row.contestantId);
      if (value === undefined) {
        throw new DomainError(
          "RANKING_SOURCE_INCOMPLETE",
          `Candidate ${row.contestantId} has no ${item.component.source} score for round ${round.roundKey}.`,
        );
      }
      return { value, weight: item.component.weight, maximum: item.maximum };
    });
    return {
      contestantId: row.contestantId,
      total: weightedPercentageTotal(parts),
      judgeCount: row.judgeCount,
    };
  });
  return {
    panelId: own.panelId,
    rows,
    inputFingerprint: stableHash({
      own: own.inputFingerprint,
      components: resolved.map((item) => item.fingerprint),
    }),
    dependencies: resolved.map((item) => item.dependency),
  };
}

/**
 * A ranking is only consumable while every upstream input still matches the
 * revision it was built from. The round's own facts are covered by
 * `sourceScoreVersion`; prior rounds and vote tallies are not.
 */
export async function rankingDependenciesCurrent(
  trx: Kysely<Database>,
  snapshot: StoredRankingSnapshot,
  mode: ExecutionMode,
  seen: Set<string> = new Set(),
): Promise<boolean> {
  if (seen.has(snapshot.roundId)) return true;
  seen.add(snapshot.roundId);
  for (const dependency of snapshot.dependencies) {
    if (dependency.kind === "round") {
      const prior = await getRoundForUpdate(trx, dependency.roundId);
      if (prior === null) return false;
      if (prior.scoreVersion !== dependency.scoreVersion) return false;
      const current = await getCurrentRankingSnapshot(trx, dependency.roundId, mode);
      if (current === null) return false;
      if (current.sourceScoreVersion !== dependency.scoreVersion) return false;
      if (current.inputFingerprint !== dependency.inputFingerprint) return false;
      if (!(await rankingDependenciesCurrent(trx, current, mode, seen))) return false;
    } else if (dependency.kind === "vote") {
      const session = await getVoteSession(trx, dependency.sessionId);
      if (session === null || session.status !== "closed") return false;
      const tally = await getClosedVoteScores(trx, dependency.sessionId);
      if (tally.totalBallots !== dependency.totalBallots) return false;
    }
  }
  return true;
}

function rankingFromSnapshot(snapshot: StoredRankingSnapshot): RankingResult {
  return {
    status: snapshot.status,
    rows: snapshot.rows as RankingResult["rows"],
    tieGroups: snapshot.tieGroups as RankingResult["tieGroups"],
    inputFingerprint: snapshot.inputFingerprint,
  };
}

function tieGroupId(group: { readonly total: DecimalValue; readonly contestants: readonly string[] }): string {
  return `tie-${stableHash({ total: group.total, contestants: group.contestants })}`;
}

function decorateTieGroups(groups: readonly { readonly total: DecimalValue; readonly contestants: readonly string[] }[]): readonly unknown[] {
  return groups.map((group) => ({ ...group, id: tieGroupId(group) }));
}

export interface ResolveRoundInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly roundId: string;
  readonly scope: string;
  /** Required when the round's ranking includes a vote component. */
  readonly voteSessionId?: string;
}

export async function resolveRound(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: ResolveRoundInput,
): Promise<CommandOutcome<StoredRankingSnapshot>> {
  const actor = runtimeActor(deps);
  return executeCommand(db, {
    commandId: input.commandId,
    activityId: input.activityId,
    capability: "competition",
    commandType: "competition.ranking.resolve",
    scope: input.scope,
    actor,
    payload: input,
  }, async (trx) => {
    requireResolutionPermission(actor);
    const activity = await getActivityForUpdate(trx, input.activityId);
    if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
    const roundRow = await getRoundForUpdate(trx, input.roundId);
    const { release, session } = await requireRunningCommandSession(trx, activity, "competition.ranking.resolve", input.scope);
    if (session === null) throw new DomainError("SESSION_NOT_RUNNING", `Scope ${input.scope} has no running execution session.`);
    if (roundRow === null) throw new DomainError("NOT_FOUND", "The competition round was not found.");
    if (roundRow.activityId !== activity.id) throw new DomainError("CROSS_ACTIVITY", "The round belongs to another activity.");
    await requireNoFormalFacts(trx, roundRow.id, session.mode);
    const round = requireRound(roundRow, activity.id);
    const artifact = requireCompetitionArtifact(activity, release);
    const config = roundConfig(artifact, round.roundKey);
    const resolved = await rankingInput(trx, activity, round, session.mode, config, artifact, input.voteSessionId);
    const ranking = computeRanking({ rows: resolved.rows, tiePolicy: "review" });
    const current = await getCurrentRankingSnapshot(trx, round.id, session.mode);
    const snapshot: StoredRankingSnapshot = {
      id: idFromCommand("ranking", input.commandId),
      activityId: activity.id,
      roundId: round.id,
      mode: session.mode,
      sourceScoreVersion: round.scoreVersion,
      inputFingerprint: resolved.inputFingerprint,
      status: ranking.status,
      rows: ranking.rows,
      tieGroups: decorateTieGroups(ranking.tieGroups),
      dependencies: resolved.dependencies,
      revision: (current?.revision ?? 0) + 1,
    };
    await insertRankingSnapshot(trx, snapshot);
    await appendEngineEvent(trx, deps, {
      type: "RankingComputed",
      activityId: activity.id,
      aggregateType: "ranking",
      aggregateId: round.id,
      revision: snapshot.revision,
      capability: "competition",
      mode: session.mode,
      scope: session.scope,
      payload: { ranking: snapshot, sourceScoreVersion: snapshot.sourceScoreVersion, inputFingerprint: snapshot.inputFingerprint },
    });
    return { body: snapshot, status: 201 };
  });
}

export interface FinalizeAdvancementInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly roundId: string;
  readonly expectedRankingRevision: number;
  readonly scope: string;
  /** Manual rounds require the explicit list; auto rounds must omit it. */
  readonly advancedContestantIds?: readonly string[];
}

function tieCrossesCutoff(ranking: RankingResult, advanceCount: number): boolean {
  return ranking.tieGroups.some((group) => {
    const start = ranking.rows.findIndex((row) => group.contestants.includes(row.contestantId));
    return start >= 0 && start < advanceCount && start + group.contestants.length > advanceCount;
  });
}

export async function finalizeAdvancement(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: FinalizeAdvancementInput,
): Promise<CommandOutcome<StoredAdvancementDecision>> {
  const actor = runtimeActor(deps);
  return executeCommand(db, {
    commandId: input.commandId,
    activityId: input.activityId,
    capability: "competition",
    commandType: "competition.advancement.finalize",
    scope: input.scope,
    actor,
    payload: input,
  }, async (trx) => {
    requireResolutionPermission(actor);
    const activity = await getActivityForUpdate(trx, input.activityId);
    if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
    const round = requireRound(await getRoundForUpdate(trx, input.roundId), activity.id);
    const { release, session } = await requireRunningCommandSession(trx, activity, "competition.advancement.finalize", input.scope);
    if (session === null) throw new DomainError("SESSION_NOT_RUNNING", `Scope ${input.scope} has no running execution session.`);
    if (session.mode !== "formal") throw new DomainError("FORMAL_MODE_REQUIRED", "Only a formal execution can advance contestants.");
    const rankingSnapshot = await getCurrentRankingSnapshot(trx, round.id, session.mode);
    if (rankingSnapshot === null) throw new DomainError("NOT_FOUND", "The round has no ranking snapshot.");
    if (rankingSnapshot.sourceScoreVersion !== round.scoreVersion) {
      throw new DomainError("STALE_RESOLUTION_INPUT", "The ranking is stale; generate the ranking again before finalizing advancement.");
    }
    if (!(await rankingDependenciesCurrent(trx, rankingSnapshot, session.mode))) {
      throw new DomainError(
        "STALE_RESOLUTION_INPUT",
        "An upstream round or vote changed after this ranking; generate the ranking again before finalizing advancement.",
      );
    }
    if (rankingSnapshot.revision !== input.expectedRankingRevision) throw new DomainError("STALE_REVISION", "The ranking changed since it was read.");
    const ranking = rankingFromSnapshot(rankingSnapshot);
    const config = roundConfig(requireCompetitionArtifact(activity, release), round.roundKey);
    const manual = config.advanceMode === "manual";
    let decisions: { contestantId: string; advanced: boolean }[];
    let status: StoredAdvancementDecision["status"];
    if (manual) {
      if (input.advancedContestantIds === undefined) {
        throw new DomainError(
          "ADVANCED_LIST_REQUIRED",
          `Round ${round.roundKey} advances by staff choice; submit the advanced contestant ids.`,
        );
      }
      const advanced = input.advancedContestantIds.map((id) => id.trim());
      if (new Set(advanced).size !== advanced.length) {
        throw new DomainError("ADVANCED_LIST_INVALID", "The advanced contestant list contains duplicates.");
      }
      const known = new Set(ranking.rows.map((row) => row.contestantId));
      if (advanced.some((id) => !known.has(id))) {
        throw new DomainError("ADVANCED_LIST_INVALID", "The advanced contestant list names a candidate outside the current ranking.");
      }
      const selected = new Set(advanced);
      decisions = ranking.rows.map((row) => ({ contestantId: row.contestantId, advanced: selected.has(row.contestantId) }));
      status = "manual";
    } else {
      const needsReview = ranking.status === "hold" && tieCrossesCutoff(ranking, round.advanceCount);
      decisions = needsReview
        ? ranking.rows.map((row) => ({ contestantId: row.contestantId, advanced: false }))
        : ranking.rows.map((row, index) => ({ contestantId: row.contestantId, advanced: index < round.advanceCount }));
      status = needsReview ? "needs_review" : "auto";
    }
    const previous = await getLatestAdvancementDecision(trx, round.id);
    const decision: StoredAdvancementDecision = {
      id: idFromCommand("advancement", input.commandId),
      activityId: activity.id,
      roundId: round.id,
      inputFingerprint: rankingSnapshot.inputFingerprint,
      status,
      decisions,
      decidedBy: status === "needs_review" ? null : actor.actorId,
      revision: (previous?.revision ?? 0) + 1,
    };
    await insertAdvancementDecision(trx, decision);
    await appendEngineEvent(trx, deps, {
      type: "AdvancementFinalized",
      activityId: activity.id,
      aggregateType: "advancement",
      aggregateId: round.id,
      revision: decision.revision,
      capability: "competition",
      mode: session.mode,
      scope: session.scope,
      payload: { decision, sourceScoreVersion: rankingSnapshot.sourceScoreVersion, inputFingerprint: rankingSnapshot.inputFingerprint },
    });
    return { body: decision, status: 201 };
  });
}

export interface RecordTieDecisionInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly roundId: string;
  readonly rankingSnapshotId: string;
  readonly tieId?: string;
  readonly inputFingerprint: string;
  readonly contestants: readonly string[];
  readonly order: readonly string[];
  readonly reason: string;
  readonly scope: string;
}

export async function recordTieDecision(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: RecordTieDecisionInput,
): Promise<CommandOutcome<StoredRankingSnapshot>> {
  const actor = runtimeActor(deps);
  return executeCommand(db, {
    commandId: input.commandId,
    activityId: input.activityId,
    capability: "competition",
    commandType: "competition.tie.decide",
    scope: input.scope,
    actor,
    payload: input,
  }, async (trx) => {
    requireResolutionPermission(actor);
    if (!input.reason.trim()) throw new DomainError("TIE_DECISION_INVALID", "A tie decision reason is required.");
    const activity = await getActivityForUpdate(trx, input.activityId);
    if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
    const round = requireRound(await getRoundForUpdate(trx, input.roundId), activity.id);
    const { session } = await requireRunningCommandSession(trx, activity, "competition.tie.decide", input.scope);
    if (session === null) throw new DomainError("SESSION_NOT_RUNNING", `Scope ${input.scope} has no running execution session.`);
    if (session.mode !== "formal") throw new DomainError("FORMAL_MODE_REQUIRED", "Only a formal execution can decide ties.");
    const current = await getCurrentRankingSnapshot(trx, round.id, session.mode);
    if (current === null || current.id !== input.rankingSnapshotId || current.inputFingerprint !== input.inputFingerprint) {
      throw new DomainError("STALE_RESOLUTION_INPUT", "The ranking snapshot is stale.");
    }
    if (current.sourceScoreVersion !== round.scoreVersion) {
      throw new DomainError("STALE_RESOLUTION_INPUT", "The ranking is stale; generate the ranking again before deciding ties.");
    }
    if (!(await rankingDependenciesCurrent(trx, current, session.mode))) {
      throw new DomainError(
        "STALE_RESOLUTION_INPUT",
        "An upstream round or vote changed after this ranking; generate the ranking again before deciding ties.",
      );
    }
    const ranking = rankingFromSnapshot(current);
    const target = ranking.tieGroups.find((group) =>
      group.contestants.length === input.contestants.length &&
      group.contestants.every((contestant) => input.contestants.includes(contestant)));
    if (input.tieId !== undefined && (target === undefined || tieGroupId(target) !== input.tieId)) {
      throw new DomainError("TIE_DECISION_INVALID", "The tie decision does not target the requested current tie group.");
    }
    const decided = applyTieDecision(ranking, {
      contestants: input.contestants,
      order: input.order,
      reason: input.reason,
    });
    const decisions = await listTieDecisions(trx, round.id);
    await insertTieDecision(trx, {
      id: idFromCommand("tie", input.commandId),
      activityId: activity.id,
      roundId: round.id,
      rankingSnapshotId: current.id,
      inputFingerprint: input.inputFingerprint,
      contestants: input.contestants,
      ordering: input.order,
      reason: input.reason.trim(),
      revision: decisions.length + 1,
    });
    const snapshot: StoredRankingSnapshot = {
      ...current,
      id: idFromCommand("ranking", input.commandId),
      status: decided.status,
      rows: decided.rows,
      tieGroups: decorateTieGroups(decided.tieGroups),
      revision: current.revision + 1,
    };
    await insertRankingSnapshot(trx, snapshot);
    await appendEngineEvent(trx, deps, {
      type: "TieDecisionRecorded",
      activityId: activity.id,
      aggregateType: "ranking",
      aggregateId: round.id,
      revision: snapshot.revision,
      capability: "competition",
      mode: session.mode,
      scope: session.scope,
      payload: { ranking: snapshot, contestants: input.contestants, order: input.order, reason: input.reason.trim(), sourceScoreVersion: current.sourceScoreVersion, inputFingerprint: current.inputFingerprint },
    });
    return { body: snapshot, status: 201 };
  });
}

export interface PodiumRoundInput {
  readonly roundId: string;
  readonly sourceScoreVersion: number;
  readonly locked: boolean;
  readonly ranking: RankingResult;
}

export interface PodiumCandidateResult {
  readonly status: "candidate" | "hold";
  readonly placements: readonly { readonly place: number; readonly contestantId: string; readonly total: DecimalValue }[];
  readonly sourceRoundIds: readonly string[];
  readonly sourceScoreVersions: readonly { readonly roundId: string; readonly sourceScoreVersion: number }[];
  readonly inputFingerprint: string;
}

export function buildPodiumCandidate(input: { readonly requiredRoundIds: readonly string[]; readonly rounds: readonly PodiumRoundInput[] }): PodiumCandidateResult {
  const sourceRoundIds = input.rounds.map((round) => round.roundId);
  const sourceScoreVersions = input.rounds.map((round) => ({ roundId: round.roundId, sourceScoreVersion: round.sourceScoreVersion }));
  const inputFingerprint = stableHash({
    requiredRoundIds: input.requiredRoundIds,
    rounds: input.rounds.map((round) => ({ roundId: round.roundId, sourceScoreVersion: round.sourceScoreVersion, locked: round.locked, ranking: round.ranking })),
  });
  const required = new Set(input.requiredRoundIds);
  const complete = required.size === input.requiredRoundIds.length &&
    input.rounds.length === input.requiredRoundIds.length &&
    sourceRoundIds.every((roundId) => required.has(roundId)) &&
    input.requiredRoundIds.every((roundId) => sourceRoundIds.includes(roundId));
  if (!complete || input.rounds.some((round) => !round.locked || round.ranking.status !== "ready" || round.ranking.tieGroups.length > 0)) {
    return { status: "hold", placements: [], sourceRoundIds, sourceScoreVersions, inputFingerprint };
  }
  const finalRoundId = input.requiredRoundIds[input.requiredRoundIds.length - 1];
  const rows = input.rounds.find((round) => round.roundId === finalRoundId)?.ranking.rows ?? [];
  return {
    status: "candidate",
    placements: rows.slice(0, 3).map((row, index) => ({
      place: index + 1,
      contestantId: row.contestantId,
      // Normalize totals read back from pre-decimal ranking snapshots so the
      // persisted placement always carries the canonical decimal string.
      total: decimalValue(row.total),
    })),
    sourceRoundIds,
    sourceScoreVersions,
    inputFingerprint,
  };
}

export interface RecomputePodiumCandidateInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly roundIds: readonly string[];
  readonly expectedInputFingerprint: string;
  readonly scope: string;
}

export async function recomputePodiumCandidate(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: RecomputePodiumCandidateInput,
): Promise<CommandOutcome<StoredPodiumCandidate>> {
  const actor = runtimeActor(deps);
  return executeCommand(db, {
    commandId: input.commandId,
    activityId: input.activityId,
    capability: "competition",
    commandType: "competition.podium.recompute",
    scope: input.scope,
    actor,
    payload: input,
  }, async (trx) => {
    requireResolutionPermission(actor);
    const activity = await getActivityForUpdate(trx, input.activityId);
    if (activity === null) throw new DomainError("NOT_FOUND", "The activity was not found.");
    const { session } = await requireRunningCommandSession(trx, activity, "competition.podium.recompute", input.scope);
    if (session === null) throw new DomainError("SESSION_NOT_RUNNING", `Scope ${input.scope} has no running execution session.`);
    if (session.mode !== "formal") throw new DomainError("FORMAL_MODE_REQUIRED", "Only a formal execution can produce podium candidates.");
    const anchorRoundId = input.roundIds[0];
    if (anchorRoundId === undefined) throw new DomainError("INVALID_INPUT", "Podium recomputation needs a frozen competition round.");
    const anchorRound = requireRound(await getRoundForUpdate(trx, anchorRoundId), activity.id);
    const release = await getRelease(trx, activity.id, anchorRound.releaseVersion);
    const plan = release?.capabilities.competition;
    if (plan === undefined || plan.ok !== true) throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", "The frozen release has no competition snapshot.");
    const artifact = plan.artifact as { readonly rounds: readonly { readonly key: string }[] };
    const requiredRoundKeys = artifact.rounds.map((round) => round.key);
    const requiredRoundIds = requiredRoundKeys.map((roundKey) => idFromCommand("round", `${activity.id}:${roundKey}`));
    const rounds: PodiumRoundInput[] = [];
    const sourceRankings: StoredPodiumSourceRanking[] = [];
    for (const [index, roundKey] of requiredRoundKeys.entries()) {
      const round = await getRoundByKeyForUpdate(trx, activity.id, roundKey);
      const roundId = requiredRoundIds[index] ?? idFromCommand("round", `${activity.id}:${roundKey}`);
      if (round === null) {
        rounds.push({ roundId, sourceScoreVersion: 0, locked: false, ranking: { status: "hold", rows: [], tieGroups: [], inputFingerprint: "missing" } });
        continue;
      }
      if (round.releaseVersion !== anchorRound.releaseVersion) {
        rounds.push({ roundId: round.id, sourceScoreVersion: round.scoreVersion, locked: false, ranking: { status: "hold", rows: [], tieGroups: [], inputFingerprint: "wrong-release" } });
        continue;
      }
      const ranking = await getCurrentRankingSnapshot(trx, round.id, session.mode);
      let rankingReady = ranking !== null && ranking.sourceScoreVersion === round.scoreVersion;
      let holdReason = ranking === null ? "missing" : "source-version-mismatch";
      if (rankingReady && ranking !== null) {
        if (!(await rankingDependenciesCurrent(trx, ranking, session.mode))) {
          rankingReady = false;
          holdReason = "upstream-changed";
        }
      }
      rounds.push({
        roundId: round.id,
        sourceScoreVersion: ranking?.sourceScoreVersion ?? round.scoreVersion,
        locked: round.state === "locked" && rankingReady,
        ranking: rankingReady && ranking !== null ? rankingFromSnapshot(ranking) : { status: "hold", rows: [], tieGroups: [], inputFingerprint: holdReason },
      });
      if (rankingReady && ranking !== null) {
        sourceRankings.push({
          roundId: round.id,
          rankingSnapshotId: ranking.id,
          sourceScoreVersion: ranking.sourceScoreVersion,
          inputFingerprint: ranking.inputFingerprint,
        });
      }
    }
    const candidate = buildPodiumCandidate({ requiredRoundIds, rounds });
    if (
      input.expectedInputFingerprint !== "*" &&
      candidate.inputFingerprint !== input.expectedInputFingerprint
    ) {
      throw new DomainError("STALE_RESOLUTION_INPUT", "The podium input fingerprint is stale.");
    }
    const previous = await getLatestPodiumCandidate(trx, activity.id);
    const stored: StoredPodiumCandidate = {
      id: idFromCommand("podium", input.commandId),
      activityId: activity.id,
      inputFingerprint: candidate.inputFingerprint,
      status: candidate.status,
      placements: candidate.placements,
      sourceRoundIds: candidate.sourceRoundIds,
      sourceScoreVersions: candidate.sourceScoreVersions,
      sourceRankings,
      revision: (previous?.revision ?? 0) + 1,
    };
    await insertPodiumCandidate(trx, stored);
    await markConsumedResultsStale(
      trx,
      deps,
      activity.id,
      { kind: "podium_candidate", dependencyIds: stored.sourceRoundIds },
      "The podium candidate was recomputed after the result was confirmed.",
    );
    await appendEngineEvent(trx, deps, {
      type: "StageResultCandidateProduced",
      activityId: activity.id,
      aggregateType: "podium_candidate",
      aggregateId: stored.id,
      revision: stored.revision,
      capability: "competition",
      mode: session.mode,
      scope: session.scope,
      payload: stored,
    });
    return { body: stored, status: 201 };
  });
}
