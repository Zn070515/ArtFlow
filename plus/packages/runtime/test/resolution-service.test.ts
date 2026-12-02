import { randomUUID } from "node:crypto";

import {
  closeDb,
  createDb,
  getCurrentRankingSnapshot,
  insertBallot,
  insertVoteOptions,
  insertVoteRecords,
  insertVoteSession,
  migrate,
} from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import type { Kysely } from "kysely";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildPodiumCandidate,
  finalizeAdvancement,
  recordTieDecision,
  recomputePodiumCandidate,
  resolveRound,
} from "../src/index.js";
import {
  recoveryDeps,
  recoveryStaff,
  seedLockedRound,
  seedSequentialRounds,
} from "./helpers/recovery-fixture.js";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_resolution_runtime_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;

describe.skipIf(!connectionString)("resolution commands on PostgreSQL", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
  });

  afterAll(async () => {
    if (!connectionString) return;
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });

  it("holds advancement at a cutoff tie until an explicit decision", async () => {
    const context = await seedLockedRound(db);
    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "resolve-final",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
    });
    expect(ranking.body.status).toBe("hold");
    expect(ranking.body.tieGroups).toMatchObject([{ total: "90.00", contestants: ["singer-a", "singer-b"], id: expect.any(String) }]);
    const tieId = (ranking.body.tieGroups[0] as { id: string }).id;
    const held = await finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "advance-held",
      activityId: context.activityId,
      roundId: context.roundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
    });
    expect(held.body.status).toBe("needs_review");
    await expect(recordTieDecision(db, recoveryDeps(recoveryStaff), {
      commandId: "tie-decision-wrong-path",
      activityId: context.activityId,
      roundId: context.roundId,
      rankingSnapshotId: ranking.body.id,
      tieId: "tie-wrong",
      inputFingerprint: ranking.body.inputFingerprint,
      contestants: ["singer-a", "singer-b"],
      order: ["singer-b", "singer-a"],
      reason: "错误路径",
      scope: "judging",
    })).rejects.toMatchObject({ code: "TIE_DECISION_INVALID" });
    const decided = await recordTieDecision(db, recoveryDeps(recoveryStaff), {
      commandId: "tie-decision-final",
      activityId: context.activityId,
      roundId: context.roundId,
      rankingSnapshotId: ranking.body.id,
      tieId,
      inputFingerprint: ranking.body.inputFingerprint,
      contestants: ["singer-a", "singer-b"],
      order: ["singer-b", "singer-a"],
      reason: "现场裁决",
      scope: "judging",
    });
    expect(decided.body.status).toBe("ready");
    const finalized = await finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "advance-final",
      activityId: context.activityId,
      roundId: context.roundId,
      expectedRankingRevision: decided.body.revision,
      scope: "judging",
    });
    expect(finalized.body).toMatchObject({ status: "auto" });
    expect(finalized.body.decisions).toEqual([
      { contestantId: "singer-b", advanced: true },
      { contestantId: "singer-a", advanced: false },
      { contestantId: "singer-c", advanced: false },
    ]);
    const podiumInput = buildPodiumCandidate({
      requiredRoundIds: [context.roundId],
      rounds: [{ roundId: context.roundId, sourceScoreVersion: 3, locked: true, ranking: {
        status: decided.body.status,
        rows: decided.body.rows as { contestantId: string; total: string; judgeCount: number }[],
        tieGroups: decided.body.tieGroups as { total: string; contestants: string[] }[],
        inputFingerprint: decided.body.inputFingerprint,
      } }],
    });
    const candidate = await recomputePodiumCandidate(db, recoveryDeps(recoveryStaff), {
      commandId: "podium-final",
      activityId: context.activityId,
      roundIds: [context.roundId],
      expectedInputFingerprint: podiumInput.inputFingerprint,
      scope: "judging",
    });
    expect(candidate.body.status).toBe("candidate");
    expect(candidate.body.sourceScoreVersions).toEqual([{ roundId: context.roundId, sourceScoreVersion: 3 }]);
    await expect(recomputePodiumCandidate(db, recoveryDeps(recoveryStaff), {
      commandId: "podium-stale",
      activityId: context.activityId,
      roundIds: [context.roundId],
      expectedInputFingerprint: "stale-fingerprint",
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_RESOLUTION_INPUT" });
  });

  it("rejects a score fact whose context no longer matches the locked performance", async () => {
    const context = await seedLockedRound(db);
    await db.updateTable("score_fact").set({ context_version: 2 })
      .where("round_id", "=", context.roundId).execute();
    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "resolve-stale-fact-context",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_CONTEXT" });
  });

  it("keeps a pure podium candidate on HOLD until locked, complete, and tie-free", () => {
    const held = buildPodiumCandidate({
      requiredRoundIds: ["final"],
      rounds: [{ roundId: "final", sourceScoreVersion: 1, locked: false, ranking: { status: "ready", rows: [], tieGroups: [], inputFingerprint: "x" } }],
    });
    expect(held.status).toBe("hold");
    const candidate = buildPodiumCandidate({
      requiredRoundIds: ["final"],
      rounds: [{
        roundId: "final",
        sourceScoreVersion: 1,
        locked: true,
        ranking: {
          status: "ready",
          rows: [{ contestantId: "singer-a", total: "91.00", judgeCount: 3 }],
          tieGroups: [],
          inputFingerprint: "x",
        },
      }],
    });
    expect(candidate.status).toBe("candidate");
    expect(candidate.placements).toEqual([{ place: 1, contestantId: "singer-a", total: "91.00" }]);
  });

  it("keeps rehearsal rankings out of formal podium candidates", async () => {
    const context = await seedLockedRound(db, "rehearsal");
    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "resolve-rehearsal",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
    });
    expect(ranking.body).toMatchObject({ mode: "rehearsal" });
    expect(await getCurrentRankingSnapshot(db, context.roundId, "rehearsal")).not.toBeNull();
    expect(await getCurrentRankingSnapshot(db, context.roundId, "formal")).toBeNull();
    await expect(recomputePodiumCandidate(db, recoveryDeps(recoveryStaff), {
      commandId: "rehearsal-podium",
      activityId: context.activityId,
      scope: "judging",
      roundIds: [context.roundId],
      expectedInputFingerprint: ranking.body.inputFingerprint,
    })).rejects.toMatchObject({ code: "FORMAL_MODE_REQUIRED" });
  });

  it("requires a closed vote session when a round counts an audience vote", async () => {
    const context = await seedLockedRound(db, "formal", {
      ranking: [{ source: "own", weight: 0.9 }, { source: "vote", weight: 0.1 }],
    });
    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "vote-weighted-resolve",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
    })).rejects.toMatchObject({ code: "VOTE_SESSION_REQUIRED" });
  });

  it("normalizes judge points and vote share before weighting", async () => {
    const context = await seedLockedRound(db, "formal", {
      ranking: [{ source: "own", weight: 0.5 }, { source: "vote", weight: 0.5 }],
      rubricMaximum: 300,
    });
    const voteSessionId = `vote-${randomUUID()}`;
    await insertVoteSession(db, {
      id: voteSessionId,
      activityId: context.activityId,
      definitionVersion: 1,
      mode: "formal",
      purpose: "score_component",
      selectionType: "single",
      maxSelections: 1,
      identityPolicy: "anonymous",
      scoringRule: { kind: "ballot_share_percent", scale: 100, decimals: 2 },
      status: "closed",
      revision: 1,
    });
    const optionIds = ["singer-a", "singer-b", "singer-c"].map((candidateId, index) => ({
      id: `option-${voteSessionId}-${candidateId}`,
      activityId: context.activityId,
      sessionId: voteSessionId,
      candidateId,
      ordinal: index + 1,
    }));
    await insertVoteOptions(db, optionIds);
    const counts = [["singer-a", 3], ["singer-b", 2], ["singer-c", 5]] as const;
    let ballotIndex = 0;
    for (const [candidateId, count] of counts) {
      const option = optionIds.find((item) => item.candidateId === candidateId);
      if (option === undefined) throw new Error(`Missing vote option for ${candidateId}.`);
      for (let index = 0; index < count; index += 1) {
        const ballotId = `ballot-${voteSessionId}-${ballotIndex++}`;
        await insertBallot(db, {
          id: ballotId,
          activityId: context.activityId,
          sessionId: voteSessionId,
          identityType: "anonymous",
          submittedAt: "2026-10-19T18:00:00Z",
        });
        await insertVoteRecords(db, [{
          id: `record-${ballotId}`,
          activity_id: context.activityId,
          session_id: voteSessionId,
          ballot_id: ballotId,
          option_id: option.id,
        }]);
      }
    }

    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "weighted-normalize-resolve",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
      voteSessionId,
    });

    expect(ranking.body.rows).toEqual([
      { contestantId: "singer-c", total: "38.33", judgeCount: 1 },
      { contestantId: "singer-a", total: "30.00", judgeCount: 1 },
      { contestantId: "singer-b", total: "25.00", judgeCount: 1 },
    ]);
  });

  it("rejects a vote session opened by another definition release", async () => {
    const context = await seedLockedRound(db, "formal", {
      ranking: [{ source: "own", weight: 0.9 }, { source: "vote", weight: 0.1 }],
    });
    const voteSessionId = `vote-${randomUUID()}`;
    await db.insertInto("vote_session").values({
      id: voteSessionId,
      activity_id: context.activityId,
      definition_version: 2,
      mode: "formal",
      purpose: "score_component",
      selection_type: "single",
      max_selections: 1,
      identity_policy: "anonymous",
      scoring_rule: JSON.stringify({ kind: "ballot_share_percent", scale: 100, decimals: 2 }),
      status: "closed",
      revision: 1,
    }).execute();

    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "vote-wrong-release",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
      voteSessionId,
    })).rejects.toMatchObject({ code: "SOURCE_RELEASE_MISMATCH" });
  });

  it("records a manual advancement choice and requires the explicit list", async () => {
    const context = await seedLockedRound(db, "formal", { advanceMode: "manual" });
    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "manual-resolve",
      activityId: context.activityId,
      roundId: context.roundId,
      scope: "judging",
    });
    expect(ranking.body.status).toBe("hold");
    await expect(finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "manual-advance-missing-list",
      activityId: context.activityId,
      roundId: context.roundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
    })).rejects.toMatchObject({ code: "ADVANCED_LIST_REQUIRED" });
    await expect(finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "manual-advance-unknown",
      activityId: context.activityId,
      roundId: context.roundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
      advancedContestantIds: ["singer-z"],
    })).rejects.toMatchObject({ code: "ADVANCED_LIST_INVALID" });
    const finalized = await finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "manual-advance-ok",
      activityId: context.activityId,
      roundId: context.roundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
      advancedContestantIds: ["singer-a"],
    });
    expect(finalized.body).toMatchObject({ status: "manual" });
    expect(finalized.body.decisions).toEqual([
      { contestantId: "singer-a", advanced: true },
      { contestantId: "singer-b", advanced: false },
      { contestantId: "singer-c", advanced: false },
    ]);
  });

  async function attachStaleVoteDependency(activityId: string, roundId: string): Promise<void> {
    const voteSessionId = `vote-${randomUUID()}`;
    await insertVoteSession(db, {
      id: voteSessionId,
      activityId,
      definitionVersion: 1,
      mode: "formal",
      purpose: "score_component",
      selectionType: "single",
      maxSelections: 1,
      identityPolicy: "anonymous",
      scoringRule: { kind: "ballot_share_percent", scale: 100, decimals: 2 },
      status: "closed",
      revision: 1,
    });
    const prior = await getCurrentRankingSnapshot(db, roundId, "formal");
    if (prior === null) throw new Error("Missing ranking snapshot for the dependency fixture.");
    await db.updateTable("ranking_snapshot")
      .set({ dependencies: JSON.stringify([{ kind: "vote", sessionId: voteSessionId, totalBallots: 10 }]) })
      .where("id", "=", prior.id)
      .execute();
  }

  it("rejects building on a prior ranking whose own upstream vote changed", async () => {
    const context = await seedSequentialRounds(db);
    await attachStaleVoteDependency(context.activityId, context.semiRoundId);

    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-nested-resolve",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_RESOLUTION_INPUT" });
  });

  it("rejects finalizing when a prior ranking's own upstream vote changed", async () => {
    const context = await seedSequentialRounds(db);
    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-nested-final-resolve",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    });
    await attachStaleVoteDependency(context.activityId, context.semiRoundId);

    await expect(finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-nested-final-advance",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_RESOLUTION_INPUT" });
  });

  it("rejects a weighted prior ranking that predates normalized snapshots", async () => {
    const context = await seedSequentialRounds(db);
    const releaseRow = await db.selectFrom("definition_release")
      .select("capabilities")
      .where("activity_id", "=", context.activityId)
      .where("version", "=", 1)
      .executeTakeFirstOrThrow();
    const capabilities = (typeof releaseRow.capabilities === "string"
      ? JSON.parse(releaseRow.capabilities)
      : releaseRow.capabilities) as {
        competition: { artifact: { rounds: { key: string; ranking?: unknown }[] } };
      };
    const semi = capabilities.competition.artifact.rounds.find((round) => round.key === "semi");
    if (semi === undefined) throw new Error("Missing semi round definition.");
    semi.ranking = [{ source: "own", weight: 0.5 }, { source: "vote", weight: 0.5 }];
    await db.updateTable("definition_release")
      .set({ capabilities: JSON.stringify(capabilities) })
      .where("activity_id", "=", context.activityId)
      .where("version", "=", 1)
      .execute();
    const prior = await getCurrentRankingSnapshot(db, context.semiRoundId, "formal");
    if (prior === null) throw new Error("Missing semi ranking snapshot.");
    await db.updateTable("ranking_snapshot")
      .set({ dependencies: JSON.stringify([]) })
      .where("id", "=", prior.id)
      .execute();

    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-legacy-weighted",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_RESOLUTION_INPUT" });
  });

  it("rejects a prior round from another definition release", async () => {
    const context = await seedSequentialRounds(db);
    await db.updateTable("competition_round")
      .set({ release_version: 2 })
      .where("id", "=", context.semiRoundId)
      .execute();

    await expect(resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-wrong-release",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    })).rejects.toMatchObject({ code: "SOURCE_RELEASE_MISMATCH" });
  });

  it("refuses to advance on a ranking whose upstream round changed", async () => {
    const context = await seedSequentialRounds(db);
    const ranking = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-final-resolve",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    });
    const prior = await getCurrentRankingSnapshot(db, context.semiRoundId, "formal");
    expect(prior).not.toBeNull();
    if (prior === null) return;
    const nextVersion = prior.sourceScoreVersion + 1;
    await db.updateTable("competition_round")
      .set({ score_version: nextVersion })
      .where("id", "=", context.semiRoundId)
      .execute();
    await db.insertInto("ranking_snapshot").values({
      id: `rerank-${randomUUID()}`,
      activity_id: context.activityId,
      round_id: context.semiRoundId,
      mode: "formal",
      source_score_version: nextVersion,
      input_fingerprint: "upstream-recalculated",
      status: "ready",
      rows: JSON.stringify(prior.rows),
      tie_groups: JSON.stringify(prior.tieGroups),
      dependencies: JSON.stringify(prior.dependencies),
      revision: prior.revision + 1,
    }).execute();

    await expect(finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-final-advance",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      expectedRankingRevision: ranking.body.revision,
      scope: "judging",
    })).rejects.toMatchObject({ code: "STALE_RESOLUTION_INPUT" });

    const reranked = await resolveRound(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-final-rerank",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      scope: "judging",
    });
    const recovered = await finalizeAdvancement(db, recoveryDeps(recoveryStaff), {
      commandId: "sequential-final-advance-recovered",
      activityId: context.activityId,
      roundId: context.finalRoundId,
      expectedRankingRevision: reranked.body.revision,
      scope: "judging",
    });
    expect(recovered.body.status).toBe("auto");
  });

  it("holds a podium candidate when a required round is missing", () => {
    const candidate = buildPodiumCandidate({
      requiredRoundIds: ["semi", "final"],
      rounds: [{
        roundId: "final",
        sourceScoreVersion: 2,
        locked: true,
        ranking: {
          status: "ready",
          rows: [{ contestantId: "singer-a", total: "91.00", judgeCount: 3 }],
          tieGroups: [],
          inputFingerprint: "final-fingerprint",
        },
      }],
    });
    expect(candidate.status).toBe("hold");
    expect(candidate.sourceRoundIds).toEqual(["final"]);
  });
});
