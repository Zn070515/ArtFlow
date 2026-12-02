import { useState } from "react";

import { releaseStudioDefinition, type StudioState } from "../../api/studio.js";
import { Badge } from "../ui/Badge.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";
import { apiErrorText } from "../ui/apiError.js";
import { useToast } from "../ui/Toast.js";

export function ReleasePanel({
  state,
  onChanged,
}: {
  readonly state: StudioState;
  readonly onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const canRelease =
    state.activity.status === "active" && state.compiled !== null && state.draft !== null;

  async function release(): Promise<void> {
    if (state.draft === null) return;
    setBusy(true);
    setError(null);
    try {
      await releaseStudioDefinition(
        state.activity.id,
        crypto.randomUUID(),
        state.draft.revision,
      );
      onChanged();
      toast.push("定义已发布，公开页会读取新的快照。");
    } catch (caught) {
      const message = apiErrorText(caught, "发布失败，请稍后重试。", "草稿已被更新，请刷新后重新发布。");
      setError(message);
      toast.push(message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card id="release-panel">
      <h2 className="ui-card__title">定义发布</h2>
      {state.releases.length === 0 ? (
        <p className="ui-card__description">还没有发布版本。</p>
      ) : (
        <ul className="release-list">
          {state.releases.map((release) => (
            <li key={release.version}>
              <span>v{release.version}</span>
              <span>{release.releasedAt.slice(0, 10)}</span>
              {release.active ? <Badge tone="success">ACTIVE</Badge> : null}
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="primary"
        disabled={!canRelease || busy}
        onClick={() => void release()}
      >
        {busy ? "正在发布…" : "发布当前编译"}
      </Button>
      {state.activity.status === "draft" ? <p className="ui-card__description">先激活活动。</p> : null}
      {state.compiled === null ? <p className="ui-card__description">先编译当前 draft。</p> : null}
      {error === null ? null : (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
