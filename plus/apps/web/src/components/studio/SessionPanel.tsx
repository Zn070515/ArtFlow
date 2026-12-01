import { useEffect, useState } from "react";

import {
  closeStudioSession,
  startStudioSession,
  type StudioState,
} from "../../api/studio.js";
import {
  EXECUTION_MODE_LABELS,
  EXECUTION_SCOPE_LABELS,
  EXECUTION_STATUS_LABELS,
  label,
} from "../format/labels.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";
import { Select } from "../ui/Select.js";
import { apiErrorText } from "../ui/apiError.js";

type Mode = "test" | "rehearsal" | "formal";

export function SessionPanel({
  state,
  onChanged,
}: {
  readonly state: StudioState;
  readonly onChanged: () => void;
}) {
  const active = state.releases.find((release) => release.active);
  const [scope, setScope] = useState(active?.declaredScopes[0] ?? "");
  // test is the least consequential mode, so an unchanged form never starts a
  // rehearsal or formal session by accident.
  const [mode, setMode] = useState<Mode>("test");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (active !== undefined && !active.declaredScopes.includes(scope)) {
      setScope(active.declaredScopes[0] ?? "");
    }
  }, [active, scope]);

  async function start(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await startStudioSession(state.activity.id, crypto.randomUUID(), scope, mode);
      setConfirming(false);
      onChanged();
    } catch (caught) {
      setError(apiErrorText(caught, "启动会话失败。", "活动或会话状态已变化，请刷新后重试。"));
    } finally {
      setBusy(false);
    }
  }

  async function close(sessionId: string, revision: number): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await closeStudioSession(state.activity.id, sessionId, crypto.randomUUID(), revision);
      onChanged();
    } catch (caught) {
      setError(apiErrorText(caught, "关闭会话失败。", "会话状态已变化，请刷新后重试。"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card id="session-panel">
      <h2 className="ui-card__title">执行会话</h2>
      {active === undefined ? (
        <p className="ui-card__description">先发布一个定义，才能启动会话。</p>
      ) : (
        <div className="session-controls">
          <Select
            label="范围"
            className="session-control-field"
            value={scope}
            onChange={(event) => {
              setScope(event.target.value);
              setConfirming(false);
            }}
          >
            {active.declaredScopes.map((item) => (
              <option key={item} value={item}>
                {label(EXECUTION_SCOPE_LABELS, item)}
              </option>
            ))}
          </Select>
          <Select
            label="模式"
            className="session-control-field"
            value={mode}
            onChange={(event) => {
              setMode(event.target.value as Mode);
              setConfirming(false);
            }}
          >
            <option value="test">{label(EXECUTION_MODE_LABELS, "test")}</option>
            <option value="rehearsal">{label(EXECUTION_MODE_LABELS, "rehearsal")}</option>
            <option value="formal">{label(EXECUTION_MODE_LABELS, "formal")}</option>
          </Select>
          {confirming ? (
            <div className="session-confirm" role="group" aria-label="确认启动会话">
              <p className="ui-card__description">
                将启动 {label(EXECUTION_SCOPE_LABELS, scope)} · {label(EXECUTION_MODE_LABELS, mode)} 会话。
                {mode === "formal"
                  ? " 正式会话会写入正式事实，不能当作彩排重复运行。"
                  : mode === "rehearsal"
                    ? " 彩排事实与正式事实分开保存。"
                    : " 测试只用于试跑，建议先确认流程。"}
              </p>
              <Button variant="primary" disabled={busy} onClick={() => void start()}>
                {busy ? "正在启动…" : `确认启动${label(EXECUTION_MODE_LABELS, mode)}会话`}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
                取消
              </Button>
            </div>
          ) : (
            <Button
              variant="primary"
              disabled={busy || scope === ""}
              onClick={() => setConfirming(true)}
            >
              启动会话
            </Button>
          )}
        </div>
      )}
      {state.sessions.length === 0 ? null : (
        <ul className="session-list">
          {state.sessions.map((session) => (
            <li key={session.id}>
              <span>
                {label(EXECUTION_SCOPE_LABELS, session.scope)} ·{" "}
                {label(EXECUTION_MODE_LABELS, session.mode)} ·{" "}
                {label(EXECUTION_STATUS_LABELS, session.status)}
              </span>
              {session.status === "running" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void close(session.id, session.revision)}
                >
                  关闭
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error === null ? null : (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
