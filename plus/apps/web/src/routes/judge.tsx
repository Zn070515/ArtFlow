import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { ApiError } from "../api/client.js";
import {
  claimJudgeSeat,
  fetchJudgeContext,
  submitJudgeScore,
  type JudgeContext,
} from "../api/judge.js";
import { JUDGING_SCOPE } from "../api/live.js";
import { Button } from "../components/ui/Button.js";
import { Card } from "../components/ui/Card.js";
import { ErrorState } from "../components/ui/ErrorState.js";
import { Input } from "../components/ui/Input.js";
import { Textarea } from "../components/ui/Textarea.js";
import { useDocumentTitle } from "../hooks/useDocumentTitle.js";

type ClaimState =
  | { readonly status: "idle" }
  | { readonly status: "claiming" }
  | { readonly status: "claimed" }
  | { readonly status: "failed"; readonly message: string };

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  return fallback;
}

export function JudgePage() {
  useDocumentTitle("评委评分 · ArtFlow");
  const { publicCode } = useParams({ from: "/judge/$publicCode" });
  const search = useSearch({ from: "/judge/$publicCode" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [claim, setClaim] = useState<ClaimState>(
    search.capability === undefined ? { status: "idle" } : { status: "claiming" },
  );
  const attempted = useRef(false);

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    const capability = search.capability;
    if (capability === undefined || capability === "") return;
    setClaim({ status: "claiming" });
    void claimJudgeSeat(publicCode, capability)
      .then(() => {
        setClaim({ status: "claimed" });
        // The capability is single-use; keep it out of the address bar.
        void navigate({
          to: "/judge/$publicCode",
          params: { publicCode },
          search: { capability: undefined },
          replace: true,
        });
      })
      .catch((error: unknown) => {
        setClaim({
          status: "failed",
          message: errorMessage(error, "评委入口无法认领，请联系工作人员。"),
        });
      });
  }, [navigate, publicCode, search.capability]);

  const context = useQuery({
    queryKey: ["judge-context"],
    queryFn: fetchJudgeContext,
    enabled: claim.status !== "claiming",
    retry: false,
    refetchInterval: 3000,
  });

  if (claim.status === "claiming") {
    return <p className="auth-loading">正在认领评委席位…</p>;
  }
  if (claim.status === "failed") {
    return <ErrorState title="入口不可用" description={claim.message} />;
  }
  if (context.isPending) {
    return <p className="auth-loading">正在加载评委上下文…</p>;
  }
  if (context.error !== null) {
    const unauthenticated = context.error instanceof ApiError && context.error.status === 401;
    return (
      <ErrorState
        title={unauthenticated ? "需要评委入口链接" : "评委上下文不可用"}
        description={unauthenticated
          ? "请使用工作人员刚生成的评委入口链接打开本页。"
          : errorMessage(context.error, "请稍后刷新重试。")}
      />
    );
  }

  return (
    <JudgeContent
      context={context.data}
      onScored={() => {
        void queryClient.invalidateQueries({ queryKey: ["judge-context"] });
      }}
    />
  );
}

function criteriaMaximum(criteria: readonly { readonly maximum: number }[]): number {
  return criteria.reduce((total, criterion) => total + criterion.maximum, 0);
}

function JudgeContent({
  context,
  onScored,
}: {
  readonly context: JudgeContext;
  readonly onScored: () => void;
}) {
  return (
    <section className="judge-page">
      <header>
        <div>
          <p className="eyebrow">评委评分 · {context.activity.title}</p>
          <h1 className="ui-page-title">
            {context.performance?.contestantName ?? "等待选手"}
          </h1>
          <p className="ui-page-meta">
            {context.round === null ? "评分会话已结束" : "评委席位已认领"}
            {context.performance === null ? "" : ` · 第 ${context.performance.sequence} 位`}
          </p>
        </div>
      </header>
      <div className="judge-workspace">
        <div className="judge-score-column">
          <ScoreCard context={context} onScored={onScored} />
        </div>
        <Card className="judge-status-panel">
          <h2 className="ui-card__title">本轮</h2>
          <p className="ui-card__description">
            {context.round === null
              ? "评分会话已结束，等待工作人员重新开始。"
              : context.performance === null
                ? "等待下一位选手…"
                : `当前第 ${context.performance.sequence} 位`}
          </p>
        </Card>
      </div>
    </section>
  );
}

function ScoreCard({
  context,
  onScored,
}: {
  readonly context: JudgeContext;
  readonly onScored: () => void;
}) {
  const criteria = context.rubric?.criteria ?? [];
  const target = context.scoring;
  const performanceId = context.performance?.id ?? null;
  const [values, setValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previous = context.existingScore;
    const next: Record<string, string> = {};
    for (const criterion of criteria) {
      const submitted = previous?.criteria[criterion.key];
      next[criterion.key] = submitted === undefined ? "" : String(submitted);
    }
    setValues(next);
    setNotes(previous?.notes ?? "");
    // Reset only when the performance changes; polling returns new objects.
  }, [performanceId, criteria.length]);

  async function submit(): Promise<void> {
    if (target === null) return;
    setBusy(true);
    setError(null);
    try {
      const parsed: Record<string, number> = {};
      for (const criterion of criteria) {
        const raw = values[criterion.key] ?? "";
        const value = Number(raw);
        if (raw.trim() === "" || !Number.isFinite(value)) {
          throw new Error(`请填写「${criterion.key}」。`);
        }
        if (value < (criterion.minimum ?? 0) || value > criterion.maximum) {
          throw new Error(`「${criterion.key}」需在 ${criterion.minimum ?? 0}–${criterion.maximum} 之间。`);
        }
        parsed[criterion.key] = value;
      }
      await submitJudgeScore({
        activityId: context.activity.id,
        roundKey: target.roundKey,
        performanceId: target.performanceId,
        panelSnapshotId: target.panelSnapshotId,
        seatId: target.seatId,
        contextVersion: target.contextVersion,
        criteria: parsed,
        notes,
        scope: JUDGING_SCOPE,
      });
      onScored();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : "评分提交失败。",
      );
    } finally {
      setBusy(false);
    }
  }

  if (context.performance === null) {
    return (
      <Card className="judge-score-card" data-testid="judge-score-card">
        <h2 className="ui-card__title">等待选手</h2>
        <p className="ui-card__description">
          {context.round === null
            ? "评分会话已结束，等待工作人员重新开始。"
            : "工作人员开表演后会自动出现评分表。"}
        </p>
      </Card>
    );
  }
  if (context.existingScore !== null) {
    return (
      <Card className="judge-score-card" data-testid="judge-score-card">
        <h2 className="ui-card__title">
          已提交 · {context.existingScore.total} / {criteriaMaximum(criteria)}
            {criteria.length === 0
              ? ""
              : `（平均 ${(Number(context.existingScore.total) / criteria.length).toFixed(2)}）`}
        </h2>
        <p className="ui-card__description" data-testid="judge-submitted">
          {context.performance.contestantName} 已评分，等待下一位选手。
        </p>
        <ul className="seat-list">
          {criteria.map((criterion) => (
            <li key={criterion.key}>
              <span>{criterion.key}</span>
              <span>{context.existingScore?.criteria[criterion.key] ?? "—"}</span>
            </li>
          ))}
        </ul>
      </Card>
    );
  }

  if (target === null) {
    return (
      <Card className="judge-score-card" data-testid="judge-score-card">
        <h2 className="ui-card__title">席位未就绪</h2>
        <p className="ui-card__description">本轮评委组尚未就绪，请等待工作人员处理。</p>
      </Card>
    );
  }

  return (
    <Card className="judge-score-card" data-testid="judge-score-card">
      <h2 className="ui-card__title">评分表</h2>
      <p className="ui-card__description">
        第 {context.performance.sequence} 位 · 每项满分制
      </p>
      <form
        className="auth-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {criteria.map((criterion) => (
          <Input
            key={criterion.key}
            label={`${criterion.key}（${criterion.minimum ?? 0}–${criterion.maximum}）`}
            type="number"
            inputMode="decimal"
            min={criterion.minimum ?? 0}
            max={criterion.maximum}
            step="0.01"
            value={values[criterion.key] ?? ""}
            onChange={(event) =>
              setValues((current) => ({ ...current, [criterion.key]: event.target.value }))
            }
          />
        ))}
        <Textarea
          label="备注"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
        />
        <Button variant="primary" type="submit" disabled={busy}>
          {busy ? "提交中…" : "提交评分"}
        </Button>
      </form>
      {error === null ? null : (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
