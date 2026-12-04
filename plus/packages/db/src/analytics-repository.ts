import { sql, type Kysely } from "kysely";

import { validBallotPredicate } from "./voting-ticket-repository.js";
import type { Database } from "./types.js";

interface StatusCountRow {
  readonly status: string;
  readonly count: number | string;
}

interface CountRow {
  readonly count: number | string;
}

interface ActivityStatusCountRow extends StatusCountRow {
  readonly activity_id: string;
}

interface ActivityCountRow extends CountRow {
  readonly activity_id: string;
}

interface ActivityScoreFactRow {
  readonly activity_id: string;
  readonly total: number | string;
  readonly current: number | string;
}

interface RosterActivityRow {
  readonly activity_id: string;
  readonly status: string;
  readonly approved_count: number | null;
  readonly revision: number;
}

export interface ActivityAnalyticsFacts {
  readonly registration: {
    readonly total: number;
    readonly byStatus: Readonly<Record<string, number>>;
  };
  readonly materialChecks: {
    readonly total: number;
    readonly byStatus: Readonly<Record<string, number>>;
    readonly requiredNotApproved: number;
  };
  readonly roster: {
    readonly status: "unknown" | "final";
    readonly approvedCount: number | null;
    readonly revision: number;
  };
  readonly competition: {
    readonly rounds: {
      readonly total: number;
      readonly byState: Readonly<Record<string, number>>;
      readonly locked: number;
    };
    readonly performances: {
      readonly total: number;
      readonly byState: Readonly<Record<string, number>>;
      readonly locked: number;
    };
    readonly scoreFacts: {
      readonly total: number;
      readonly current: number;
    };
  };
  readonly voting: {
    readonly sessions: {
      readonly total: number;
      readonly byStatus: Readonly<Record<string, number>>;
    };
    readonly validBallots: number;
  };
  readonly publishing: {
    readonly stageResults: {
      readonly total: number;
      readonly byStatus: Readonly<Record<string, number>>;
      readonly stale: number;
      readonly confirmedWithoutActiveRelease: number;
    };
    readonly resultReleases: {
      readonly total: number;
      readonly byStatus: Readonly<Record<string, number>>;
    };
  };
  readonly archive: {
    readonly totalPackages: number;
    readonly currentPackages: number;
  };
}

function numberValue(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

function statusMap(rows: readonly StatusCountRow[]): Readonly<Record<string, number>> {
  return Object.fromEntries(
    [...rows]
      .sort((left, right) => left.status.localeCompare(right.status))
      .map((row) => [row.status, numberValue(row.count)]),
  );
}

function total(statuses: Readonly<Record<string, number>>): number {
  return Object.values(statuses).reduce((sum, count) => sum + count, 0);
}

function activityStatusMap(
  rows: readonly ActivityStatusCountRow[],
): Map<string, Readonly<Record<string, number>>> {
  const grouped = new Map<string, StatusCountRow[]>();
  for (const row of rows) {
    const item = { status: row.status, count: row.count };
    const bucket = grouped.get(row.activity_id);
    if (bucket === undefined) grouped.set(row.activity_id, [item]);
    else bucket.push(item);
  }
  return new Map([...grouped].map(([activityId, statuses]) => [activityId, statusMap(statuses)]));
}

function activityCountMap(rows: readonly ActivityCountRow[]): Map<string, number> {
  return new Map(rows.map((row) => [row.activity_id, numberValue(row.count)]));
}

function activityScoreMap(
  rows: readonly ActivityScoreFactRow[],
): Map<string, { readonly total: number; readonly current: number }> {
  return new Map(rows.map((row) => [row.activity_id, {
    total: numberValue(row.total),
    current: numberValue(row.current),
  }]));
}

function idList(ids: readonly string[]) {
  return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

export function emptyActivityAnalyticsFacts(): ActivityAnalyticsFacts {
  return {
    registration: { total: 0, byStatus: {} },
    materialChecks: { total: 0, byStatus: {}, requiredNotApproved: 0 },
    roster: { status: "unknown", approvedCount: null, revision: 0 },
    competition: {
      rounds: { total: 0, byState: {}, locked: 0 },
      performances: { total: 0, byState: {}, locked: 0 },
      scoreFacts: { total: 0, current: 0 },
    },
    voting: { sessions: { total: 0, byStatus: {} }, validBallots: 0 },
    publishing: {
      stageResults: { total: 0, byStatus: {}, stale: 0, confirmedWithoutActiveRelease: 0 },
      resultReleases: { total: 0, byStatus: {} },
    },
    archive: { totalPackages: 0, currentPackages: 0 },
  };
}

interface AnalyticsBatchMaps {
  readonly registration: Map<string, Readonly<Record<string, number>>>;
  readonly materialChecks: Map<string, Readonly<Record<string, number>>>;
  readonly requiredNotApproved: Map<string, number>;
  readonly roster: Map<string, RosterActivityRow>;
  readonly rounds: Map<string, Readonly<Record<string, number>>>;
  readonly performances: Map<string, Readonly<Record<string, number>>>;
  readonly scoreFacts: Map<string, { readonly total: number; readonly current: number }>;
  readonly voteSessions: Map<string, Readonly<Record<string, number>>>;
  readonly validBallots: Map<string, number>;
  readonly stageResults: Map<string, Readonly<Record<string, number>>>;
  readonly staleStageResults: Map<string, number>;
  readonly confirmedWithoutActiveRelease: Map<string, number>;
  readonly resultReleases: Map<string, Readonly<Record<string, number>>>;
  readonly archivePackages: Map<string, number>;
  readonly currentArchives: Map<string, number>;
}

function factsFromMaps(activityId: string, maps: AnalyticsBatchMaps): ActivityAnalyticsFacts {
  const registration = maps.registration.get(activityId) ?? {};
  const materialChecks = maps.materialChecks.get(activityId) ?? {};
  const rounds = maps.rounds.get(activityId) ?? {};
  const performances = maps.performances.get(activityId) ?? {};
  const voteSessions = maps.voteSessions.get(activityId) ?? {};
  const stageResults = maps.stageResults.get(activityId) ?? {};
  const resultReleases = maps.resultReleases.get(activityId) ?? {};
  const roster = maps.roster.get(activityId);
  const scoreFacts = maps.scoreFacts.get(activityId) ?? { total: 0, current: 0 };

  return {
    registration: { total: total(registration), byStatus: registration },
    materialChecks: {
      total: total(materialChecks),
      byStatus: materialChecks,
      requiredNotApproved: maps.requiredNotApproved.get(activityId) ?? 0,
    },
    roster: {
      status: roster?.status === "final" ? "final" : "unknown",
      approvedCount: roster?.approved_count ?? null,
      revision: roster?.revision ?? 0,
    },
    competition: {
      rounds: { total: total(rounds), byState: rounds, locked: rounds.locked ?? 0 },
      performances: {
        total: total(performances),
        byState: performances,
        locked: performances.locked ?? 0,
      },
      scoreFacts,
    },
    voting: {
      sessions: { total: total(voteSessions), byStatus: voteSessions },
      validBallots: maps.validBallots.get(activityId) ?? 0,
    },
    publishing: {
      stageResults: {
        total: total(stageResults),
        byStatus: stageResults,
        stale: maps.staleStageResults.get(activityId) ?? 0,
        confirmedWithoutActiveRelease: maps.confirmedWithoutActiveRelease.get(activityId) ?? 0,
      },
      resultReleases: { total: total(resultReleases), byStatus: resultReleases },
    },
    archive: {
      totalPackages: maps.archivePackages.get(activityId) ?? 0,
      currentPackages: maps.currentArchives.get(activityId) ?? 0,
    },
  };
}

/**
 * Reads the same aggregates as `readActivityAnalytics` in a fixed number of
 * queries, grouped by activity. Workspace cards and the Ops risk board ask for
 * many activities at once; per-activity reads multiplied 15 queries by N.
 */
export async function readActivityAnalyticsBatch(
  db: Kysely<Database>,
  activityIds: readonly string[],
): Promise<ReadonlyMap<string, ActivityAnalyticsFacts>> {
  const ids = [...new Set(activityIds)];
  if (ids.length === 0) return new Map();
  const list = idList(ids);
  const [
    registrations,
    materialChecks,
    requiredNotApproved,
    rosterRows,
    rounds,
    performances,
    scoreFacts,
    voteSessions,
    validBallots,
    stageResults,
    staleStageResults,
    confirmedWithoutActiveRelease,
    resultReleases,
    archivePackages,
    currentArchives,
  ] = await Promise.all([
    sql<ActivityStatusCountRow>`
      select activity_id, status, count(*)::int as count
        from registration
       where activity_id in (${list})
       group by activity_id, status
    `.execute(db),
    sql<ActivityStatusCountRow>`
      select activity_id, status, count(*)::int as count
        from material_check
       where activity_id in (${list})
       group by activity_id, status
    `.execute(db),
    sql<ActivityCountRow>`
      select activity_id, count(*)::int as count
        from material_check
       where activity_id in (${list})
         and required = true
         and status <> 'approved'
       group by activity_id
    `.execute(db),
    db.selectFrom("roster")
      .select(["activity_id", "status", "approved_count", "revision"])
      .where("activity_id", "in", ids)
      .execute(),
    sql<ActivityStatusCountRow>`
      select activity_id, state as status, count(*)::int as count
        from competition_round
       where activity_id in (${list})
       group by activity_id, state
    `.execute(db),
    sql<ActivityStatusCountRow>`
      select activity_id, state as status, count(*)::int as count
        from performance
       where activity_id in (${list})
       group by activity_id, state
    `.execute(db),
    sql<ActivityScoreFactRow>`
      select activity_id,
             count(*)::int as total,
             count(*) filter (where current = true)::int as current
        from score_fact
       where activity_id in (${list})
       group by activity_id
    `.execute(db),
    sql<ActivityStatusCountRow>`
      select activity_id, status, count(*)::int as count
        from vote_session
       where activity_id in (${list})
       group by activity_id, status
    `.execute(db),
    sql<ActivityCountRow>`
      select ballot.activity_id, count(*)::int as count
        from ballot
        left join ticket on ticket.id = ballot.ticket_id
       where ballot.activity_id in (${list})
         and ${validBallotPredicate}
       group by ballot.activity_id
    `.execute(db),
    sql<ActivityStatusCountRow>`
      select activity_id, status, count(*)::int as count
        from stage_result
       where activity_id in (${list})
       group by activity_id, status
    `.execute(db),
    sql<ActivityCountRow>`
      select activity_id, count(*)::int as count
        from stage_result
       where activity_id in (${list})
         and stale_at is not null
       group by activity_id
    `.execute(db),
    sql<ActivityCountRow>`
      select stage_result.activity_id, count(*)::int as count
        from stage_result
        left join result_release
          on result_release.activity_id = stage_result.activity_id
         and result_release.stage_result_id = stage_result.id
         and result_release.status = 'active'
       where stage_result.activity_id in (${list})
         and stage_result.status = 'confirmed'
         and stage_result.stale_at is null
         and result_release.id is null
       group by stage_result.activity_id
    `.execute(db),
    sql<ActivityStatusCountRow>`
      select activity_id, status, count(*)::int as count
        from result_release
       where activity_id in (${list})
       group by activity_id, status
    `.execute(db),
    sql<ActivityCountRow>`
      select activity_id, count(*)::int as count
        from archive_package
       where activity_id in (${list})
       group by activity_id
    `.execute(db),
    sql<ActivityCountRow>`
      select activity_id, count(*)::int as count
        from archive_package
       where activity_id in (${list})
         and is_current = true
       group by activity_id
    `.execute(db),
  ]);

  const maps: AnalyticsBatchMaps = {
    registration: activityStatusMap(registrations.rows),
    materialChecks: activityStatusMap(materialChecks.rows),
    requiredNotApproved: activityCountMap(requiredNotApproved.rows),
    roster: new Map(rosterRows.map((row) => [row.activity_id, row])),
    rounds: activityStatusMap(rounds.rows),
    performances: activityStatusMap(performances.rows),
    scoreFacts: activityScoreMap(scoreFacts.rows),
    voteSessions: activityStatusMap(voteSessions.rows),
    validBallots: activityCountMap(validBallots.rows),
    stageResults: activityStatusMap(stageResults.rows),
    staleStageResults: activityCountMap(staleStageResults.rows),
    confirmedWithoutActiveRelease: activityCountMap(confirmedWithoutActiveRelease.rows),
    resultReleases: activityStatusMap(resultReleases.rows),
    archivePackages: activityCountMap(archivePackages.rows),
    currentArchives: activityCountMap(currentArchives.rows),
  };

  return new Map(ids.map((activityId) => [activityId, factsFromMaps(activityId, maps)]));
}

export async function readActivityAnalytics(
  db: Kysely<Database>,
  activityId: string,
): Promise<ActivityAnalyticsFacts> {
  const batch = await readActivityAnalyticsBatch(db, [activityId]);
  return batch.get(activityId) ?? emptyActivityAnalyticsFacts();
}
