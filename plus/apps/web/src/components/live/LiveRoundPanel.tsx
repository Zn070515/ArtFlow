import { useEffect, useState } from "react";

import {
  activatePanel,
  advancePerformance,
  describeLiveError,
  lockPerformance,
  lockRound,
  openPerformance,
  prepareRound,
  reopenRoundForCorrection,
  resetRehearsal,
  resolveRound,
  type LiveRound,
  type LiveState,
} from "../../api/live.js";
import { fetchVotingSessions } from "../../api/voting.js";
import {
  label,
  participantLabel,
  PERFORMANCE_STATE_LABELS,
  ROUND_STATE_LABELS,
  SCORING_METHOD_LABELS,
  SEAT_STATE_LABELS,
} from "../format/labels.js";
import { Badge } from "../ui/Badge.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";
import { ConfirmDialog, ReasonDialog } from "../ui/Dialog.js";
import { Input } from "../ui/Input.js";
import { Select } from "../ui/Select.js";
import { Table } from "../ui/Table.js";
import { liveDisplayRanks } from "./ranking.js";

interface JudgeDraft {
  readonly judgeId: string;
  readonly seatKey: string;
}

export function LiveRoundPanel({
  state,
  live,
  sessionMode,
  onChanged,
  canPrepare = true,
  canManageSetup = true,
  canResolve = true,
}: {
  readonly state: LiveState;
  readonly live: LiveRound;
  readonly sessionMode?: "test" | "rehearsal" | "formal";
  readonly onChanged: () => void;
  /** Preparing a round also accepts competition.round.prepare. */
  readonly canPrepare?: boolean;
  /** Panel, performance, lock, reopen and reset commands require competition.manage. */
  readonly canManageSetup?: boolean;
  /** Ranking resolution also accepts competition.score.write. */
  readonly canResolve?: boolean;
}) {
  const config = live.config;
  const round = live.round;
  const sessionRunning = state.session !== null && state.session.status === "running";
  const [judges, setJudges] = useState<readonly JudgeDraft[]>(() =>
    Array.from({ length: config.judgeCount }, (_, index) => ({
      judgeId: `judge-${index + 1}`,
      seatKey: `seat-${index + 1}`,
    })),
  );
  const [contestantId, setContestantId] = useState(state.participantIds[0] ?? "");
  const [nextContestantId, setNextContestantId] = useState("");
  const [busy, setBusy] = useState(false);
  const voteComponents = (config.ranking ?? []).filter((item) => item.source === "vote");
  const needsVoteSession = voteComponents.length > 0;
  const [voteSessions, setVoteSessions] = useState<
    readonly { readonly id: string; readonly label: string }[]
  >([]);
  const [voteSessionId, setVoteSessionId] = useState("");

  useEffect(() => {
    if (!needsVoteSession) return;
    let cancelled = false;
    void fetchVotingSessions(state.activity.id)
      .then((snapshot) => {
        if (cancelled) return;
        const selectable = snapshot.sessions.filter((session) =>
          session.status === "closed" &&
          session.mode === sessionMode &&
          session.purpose === "score_component",
        );
        setVoteSessions(selectable.map((session) => ({
          id: session.id,
          label: `${session.id.slice(0, 8)}… · ${session.candidateCount} 位候选`,
        })));
        setVoteSessionId((current) => current !== "" ? current : (selectable[0]?.id ?? ""));
      })
      .catch(() => {
        if (!cancelled) setVoteSessions([]);
      });
    return () => { cancelled = true; };
  }, [needsVoteSession, sessionMode, state.activity.id]);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>, fallback: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (caught) {
      setError(describeLiveError(caught, fallback));
    } finally {
      setBusy(false);
    }
  }

  function updateJudge(index: number, patch: Partial<JudgeDraft>): void {
    setJudges((current) =>
      current.map((judge, position) => (position === index ? { ...judge, ...patch } : judge)),
    );
  }

  function prepare(): Promise<void> {
    return run(() => prepareRound(state.activity.id, config.key).then(() => undefined), "准备回合失败。");
  }

  function activate(): Promise<void> {
    return run(
      () => activatePanel(state.activity.id, config.key, judges).then(() => undefined),
      "激活评委组失败。",
    );
  }

  function open(): Promise<void> {
    if (round === null || contestantId === "") return Promise.resolve();
    const existing = live.performances.find((item) => item.contestantId === contestantId);
    const sequence = existing?.sequence ??
      live.performances.reduce((highest, item) => Math.max(highest, item.sequence), 0) + 1;
    return run(
      () =>
        openPerformance(state.activity.id, config.key, {
          performanceId: existing?.id ?? crypto.randomUUID(),
          contestantId,
          sequence,
        }).then(() => undefined),
      "开表演失败。",
    );
  }

  function advance(): Promise<void> {
    const current = live.performances.find((performance) => performance.state === "open");
    if (current === undefined || nextContestantId === "") return Promise.resolve();
    const nextSequence = live.performances.reduce((highest, item) => Math.max(highest, item.sequence), 0) + 1;
    return run(
      () =>
        advancePerformance(state.activity.id, config.key, current.id, {
          nextContestantId,
          nextSequence,
        }).then(() => undefined),
      "切换下一位失败。",
    );
  }

  function lockOne(performanceId: string): Promise<void> {
    return run(
      () => lockPerformance(state.activity.id, config.key, performanceId).then(() => undefined),
      "锁表演失败。",
    );
  }

  function lockCurrentRound(): Promise<void> {
    if (round === null) return Promise.resolve();
    return run(
      () => lockRound(state.activity.id, config.key, round.revision).then(() => undefined),
      "锁轮失败。",
    );
  }

  function resolve(): Promise<void> {
    const selected = needsVoteSession ? voteSessionId : "";
    return run(
      () => (selected === ""
        ? resolveRound(state.activity.id, config.key)
        : resolveRound(state.activity.id, config.key, selected)
      ).then(() => undefined),
      needsVoteSession && selected === ""
        ? "这一轮计入观众投票，请先选择已关闭的计分投票场次。"
        : "生成排名失败。",
    );
  }

  function reopenForCorrection(reason: string): Promise<void> {
    if (round === null) return Promise.resolve();
    return run(
      () => reopenRoundForCorrection(state.activity.id, config.key, round.revision, reason).then(() => undefined),
      "打开评分更正窗口失败。",
    );
  }

  function reset(): Promise<void> {
    if (round === null || (sessionMode !== "test" && sessionMode !== "rehearsal")) {
      return Promise.resolve();
    }
    return run(
      () => resetRehearsal(state.activity.id, config.key, sessionMode).then(() => undefined),
      "重置排练失败。",
    );
  }

  const allLocked = live.performances.length > 0 &&
    live.performances.every((performance) => performance.state === "locked");
  const openPerformanceRow = live.performances.find((performance) => performance.state === "open");
  const displayRanks = live.ranking === null
    ? []
    : liveDisplayRanks(live.ranking.rows, live.ranking.tieGroups);

  return (
    <Card className="live-round-card" data-testid={`live-round-${config.key}`}>
      <h2 className="ui-card__title">
        {config.label ?? config.key} · {round === null ? "未准备" : label(ROUND_STATE_LABELS, round.state, "未准备")}
      </h2>
      <p className="ui-card__description">
        评委 {config.judgeCount} 人 · 最少 {config.minimumJudges} 人 ·{" "}
        {label(SCORING_METHOD_LABELS, config.scoringMethod)} · 晋级 {config.advanceCount}
      </p>

      {round === null && canPrepare ? (
        <>
          <Button variant="primary" disabled={busy || !sessionRunning} onClick={() => void prepare()}>
            准备回合
          </Button>
          {sessionRunning ? null : (
            <p className="ui-card__description">先启动评分会话，再准备回合。</p>
          )}
        </>
      ) : null}

      {round !== null && live.panel === null && canManageSetup ? (
        <div className="panel-form">
          <p className="ui-card__description">评委组（judgeId / seatKey）</p>
          {judges.map((judge, index) => (
            <div className="judge-row" key={index}>
              <Input
                label={`评委 ${index + 1} 标识`}
                value={judge.judgeId}
                onChange={(event) => updateJudge(index, { judgeId: event.target.value })}
              />
              <Input
                label={`评委 ${index + 1} 座位键`}
                value={judge.seatKey}
                onChange={(event) => updateJudge(index, { seatKey: event.target.value })}
              />
            </div>
          ))}
          <Button variant="primary" disabled={busy} onClick={() => void activate()}>
            激活评委组
          </Button>
        </div>
      ) : null}

      {live.panel === null ? null : (
        <div className="panel-summary">
          <p className="ui-card__description">
            评委组：{live.panel.expectedJudges} 人 · 最低 {live.panel.minimumJudges} 人
          </p>
          <ul className="seat-list">
            {live.seats.map((seat, index) => (
              <li key={seat.id}>
                <span>评委席 {index + 1}</span>
                <Badge tone={seat.state === "assigned" ? "success" : "neutral"}>
                  {label(SEAT_STATE_LABELS, seat.state)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}

      {round !== null && live.panel !== null && round.state === "scoring" && canManageSetup ? (
        <div className="performance-form">
          <Select
            label="开表演选手"
            value={contestantId}
            onChange={(event) => setContestantId(event.target.value)}
          >
            {state.participantIds.map((participantId) => (
              <option key={participantId} value={participantId}>
                {participantLabel(state.participantNames, participantId)}
              </option>
            ))}
          </Select>
          <Button
            variant="primary"
            disabled={busy || contestantId === "" || openPerformanceRow !== undefined}
            onClick={() => void open()}
          >
            开表演
          </Button>
        </div>
      ) : null}

      {openPerformanceRow !== undefined && canManageSetup ? (
        <div className="performance-form">
          <Select
            label="下一位选手"
            value={nextContestantId}
            onChange={(event) => setNextContestantId(event.target.value)}
          >
            <option value="">选择下一位</option>
            {state.participantIds
              .filter((participantId) => live.performances.every((item) => item.contestantId !== participantId))
              .map((participantId) => (
                <option key={participantId} value={participantId}>
                  {participantLabel(state.participantNames, participantId)}
                </option>
              ))}
          </Select>
          <Button
            variant="secondary"
            disabled={busy || nextContestantId === ""}
            onClick={() => void advance()}
          >
            锁定当前并切到下一位
          </Button>
        </div>
      ) : null}

      {live.performances.length === 0 ? null : (
        <Table caption="表演与评分进度">
          <thead>
            <tr>
              <th scope="col">序号</th>
              <th scope="col">选手</th>
              <th scope="col">状态</th>
              <th scope="col">评分进度</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {live.performances.map((performance) => (
              <tr key={performance.id}>
                <td data-label="序号">{performance.sequence}</td>
                <td data-label="选手">{participantLabel(state.participantNames, performance.contestantId)}</td>
                <td data-label="状态">{label(PERFORMANCE_STATE_LABELS, performance.state)}</td>
                <td data-label="评分进度" data-testid={`score-count-${performance.contestantId}`}>
                  {performance.scoreCount}/{performance.expectedJudges}
                </td>
                <td data-label="操作">
                  {performance.state === "open" && canManageSetup ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void lockOne(performance.id)}
                    >
                      锁表演
                    </Button>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {round !== null && (canManageSetup || canResolve) ? (
        <div className="session-controls live-round-actions">
          {canManageSetup ? (
            <Button
              variant="secondary"
              disabled={busy || round.state !== "scoring" || !allLocked}
              onClick={() => void lockCurrentRound()}
            >
              锁轮
            </Button>
          ) : null}
          {canResolve ? (
            <>
              {needsVoteSession ? (
                <Select
                  label="计入的投票场次"
                  value={voteSessionId}
                  onChange={(event) => setVoteSessionId(event.target.value)}
                >
                  {voteSessions.length === 0 ? <option value="">没有已关闭的计分投票</option> : null}
                  {voteSessions.map((session) => (
                    <option key={session.id} value={session.id}>{session.label}</option>
                  ))}
                </Select>
              ) : null}
              <Button
                variant="primary"
                disabled={
                  busy ||
                  live.performances.length === 0 ||
                  openPerformanceRow !== undefined ||
                  (needsVoteSession && voteSessionId === "")
                }
                onClick={() => void resolve()}
              >
                生成排名
              </Button>
            </>
          ) : null}
          {canManageSetup && sessionMode === "formal" && round.state === "locked" ? (
            <Button variant="secondary" disabled={busy} onClick={() => setReopenOpen(true)}>
              打开评分更正窗口
            </Button>
          ) : null}
        </div>
      ) : null}

      {round !== null && canManageSetup && (round.state !== "scoring" || !allLocked) ? (
        <p className="ui-card__description">
          {round.state === "locked"
            ? "本轮已锁定。"
            : round.state !== "scoring"
              ? "回合进入评分后才能锁轮。"
              : "先锁定所有表演，再锁轮。"}
        </p>
      ) : null}
      {round !== null && canResolve && (live.performances.length === 0 || openPerformanceRow !== undefined) ? (
        <p className="ui-card__description">
          {live.performances.length === 0 ? "先开表演。" : "先锁定当前表演，再生成排名。"}
        </p>
      ) : null}

      {live.ranking === null ? null : (
        <div className="ranking-block">
          <Table caption="当前排名">
            <thead>
              <tr>
                <th scope="col">名次</th>
                <th scope="col">选手</th>
                <th scope="col">总分</th>
                <th scope="col">评委数</th>
              </tr>
            </thead>
            <tbody>
              {live.ranking.rows.map((row, index) => (
                <tr key={row.contestantId}>
                  <td data-label="名次">{displayRanks[index] ?? index + 1}</td>
                  <td data-label="选手">{participantLabel(state.participantNames, row.contestantId)}</td>
                  <td data-label="总分">{row.total}</td>
                  <td data-label="评委数">{row.judgeCount}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {live.ranking.tieGroups.length === 0 ? null : (
            <p className="ui-field__error" role="alert">
              存在同分：{live.ranking.tieGroups.map((group) => group.contestants.join(" / ")).join("；")}
            </p>
          )}
        </div>
      )}

      {round !== null && canManageSetup && (sessionMode === "test" || sessionMode === "rehearsal") ? (
        <div className="session-controls">
          <Button variant="danger" disabled={busy} onClick={() => setResetOpen(true)}>
            重置排练
          </Button>
        </div>
      ) : null}

      {error === null ? null : (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}

      <ReasonDialog
        open={reopenOpen}
        title="重新打开本轮"
        description="轮次会回到评分状态，所有修正都会留下审计记录。"
        label="审计原因"
        defaultValue="发布前核对评委评分"
        confirmLabel="重新打开"
        onCancel={() => setReopenOpen(false)}
        onConfirm={(reason) => {
          setReopenOpen(false);
          void reopenForCorrection(reason);
        }}
      />

      <ConfirmDialog
        open={resetOpen}
        title="清空排练数据？"
        description="本回合的排练分数会被清除，并回到准备状态。"
        confirmLabel="清空并回到准备状态"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={() => {
          setResetOpen(false);
          void reset();
        }}
      />
    </Card>
  );
}
