import { expect, it } from "vitest";

import {
  compileCompetitionDefinition,
  createCompetitionDefinition,
} from "../src/index.js";

function configuredDefinition(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1 as const,
    payload: {
      schemaVersion: 1,
      nodes: [
        { key: "roster", type: "roster" },
        { key: "final", type: "round", round: "final" },
        { key: "result", type: "output" },
      ],
      edges: [
        { from: "roster", to: "final" },
        { from: "final", to: "result" },
      ],
      rounds: [{ key: "final", minimumJudges: 3, judgeCount: 5, completion: "minimum_valid" }],
      rubric: { criteria: [{ key: "technique", weight: 1, maximum: 100 }] },
      tiePolicy: "review",
      ...overrides,
    },
  };
}

it("compiles round, rubric, panel, completion, and tie policy into the release artifact", () => {
  const result = compileCompetitionDefinition(configuredDefinition());

  expect(result).toMatchObject({ ok: true });
  if (!result.ok) return;
  expect(result.artifact).toMatchObject({
    rounds: [{ key: "final", minimumJudges: 3, judgeCount: 5 }],
    tiePolicy: "review",
  });
});

it("reports a malformed ranking component instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rounds: [{
      key: "final",
      minimumJudges: 3,
      judgeCount: 5,
      completion: "minimum_valid",
      ranking: [null],
    }],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "RANKING_COMPONENT_INVALID" }),
    ]),
  });
});

it("reports a malformed node instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({ nodes: [null] }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "NODE_INVALID" }),
    ]),
  });
});

it("reports a malformed round instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({ rounds: [null] }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "ROUND_INVALID" }),
    ]),
  });
});

it("rejects a round whose minimum judge count exceeds its panel size", () => {
  const result = compileCompetitionDefinition(
    configuredDefinition({ rounds: [{ key: "final", minimumJudges: 3, judgeCount: 2 }] }),
  );

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "MINIMUM_JUDGES_INVALID" }),
    ]),
  });
});

it("preserves declaration order and compiles weighted ranking components", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    nodes: [
      { key: "roster", type: "roster" },
      { key: "z_prelim", type: "round" },
      { key: "a_final", type: "round" },
      { key: "result", type: "output" },
    ],
    edges: [
      { from: "roster", to: "z_prelim" },
      { from: "z_prelim", to: "a_final" },
      { from: "a_final", to: "result" },
    ],
    rounds: [
      { key: "z_prelim", minimumJudges: 1, judgeCount: 3, completion: "minimum_valid", advanceCount: 5 },
      {
        key: "a_final",
        label: "决赛",
        minimumJudges: 1,
        judgeCount: 3,
        completion: "minimum_valid",
        ranking: [
          { source: "own", weight: 0.6 },
          { source: "round", roundKey: "z_prelim", weight: 0.3 },
          { source: "vote", weight: 0.1 },
        ],
      },
    ],
  }));

  expect(result).toMatchObject({ ok: true });
  if (!result.ok) return;
  const artifact = result.artifact as {
    readonly rounds: readonly { readonly key: string; readonly label?: string; readonly advanceMode?: string; readonly ranking?: unknown }[];
  };
  expect(artifact.rounds.map((round) => round.key)).toEqual(["z_prelim", "a_final"]);
  expect(artifact.rounds[1]).toMatchObject({
    label: "决赛",
    advanceMode: "auto",
    ranking: [
      { source: "own", weight: 0.6 },
      { source: "round", roundKey: "z_prelim", weight: 0.3 },
      { source: "vote", weight: 0.1 },
    ],
  });
});

it("rejects ranking weights that do not sum to one", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rounds: [{
      key: "final",
      minimumJudges: 1,
      judgeCount: 3,
      completion: "minimum_valid",
      ranking: [{ source: "own", weight: 0.6 }, { source: "vote", weight: 0.2 }],
    }],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([expect.objectContaining({ code: "RANKING_WEIGHT_SUM" })]),
  });
});

it("reports a node without a string key instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({ nodes: [{ type: "roster" }] }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "NODE_INVALID" }),
    ]),
  });
});

it("reports a round without a string key instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rounds: [{ minimumJudges: 3, judgeCount: 5, completion: "minimum_valid" }],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "ROUND_INVALID" }),
    ]),
  });
});

it("reports a rubric criterion without a string key instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rubric: { criteria: [{ weight: 1, maximum: 100 }] },
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "CRITERION_INVALID" }),
    ]),
  });
});

it("reports a malformed rubric criterion instead of throwing", () => {
  const result = compileCompetitionDefinition(configuredDefinition({ rubric: { criteria: [null] } }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "CRITERION_INVALID" }),
    ]),
  });
});

it("rejects a weighted ranking without a positive rubric maximum", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rubric: { criteria: [] },
    rounds: [{
      key: "final",
      minimumJudges: 3,
      judgeCount: 5,
      completion: "minimum_valid",
      ranking: [{ source: "own", weight: 0.5 }, { source: "vote", weight: 0.5 }],
    }],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "RUBRIC_MAXIMUM_REQUIRED" }),
    ]),
  });
});

it("rejects an unknown round field instead of silently keeping it", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    rounds: [{
      key: "final",
      minimumJudges: 1,
      judgeCount: 3,
      completion: "minimum_valid",
      weight: 0.6,
    }],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([expect.objectContaining({ code: "UNKNOWN_ROUND_FIELD" })]),
  });
});

it("rejects a ranking that references a later round", () => {
  const result = compileCompetitionDefinition(configuredDefinition({
    nodes: [
      { key: "roster", type: "roster" },
      { key: "early", type: "round" },
      { key: "late", type: "round" },
      { key: "result", type: "output" },
    ],
    edges: [
      { from: "roster", to: "early" },
      { from: "early", to: "late" },
      { from: "late", to: "result" },
    ],
    rounds: [
      {
        key: "early",
        minimumJudges: 1,
        judgeCount: 3,
        completion: "minimum_valid",
        ranking: [
          { source: "own", weight: 0.5 },
          { source: "round", roundKey: "late", weight: 0.5 },
        ],
      },
      { key: "late", minimumJudges: 1, judgeCount: 3, completion: "minimum_valid" },
    ],
  }));

  expect(result).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([expect.objectContaining({ code: "RANKING_ROUND_UNKNOWN" })]),
  });
});

it("keeps the empty competition definition compilable", () => {
  const result = compileCompetitionDefinition(createCompetitionDefinition(
    [
      { key: "roster", type: "roster" },
      { key: "result", type: "output" },
    ],
    [{ from: "roster", to: "result" }],
  ));

  expect(result.ok).toBe(true);
});
