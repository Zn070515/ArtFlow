import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { ApiError } from "../../api/client.js";
import { compileStudioDefinition, type StudioState } from "../../api/studio.js";
import { CompileDiagnostics, compileIssues } from "./CompileDiagnostics.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";
import { apiErrorText } from "../ui/apiError.js";
import { CapabilityEditor } from "./editors/CapabilityEditor.js";
import { patchCapabilityPayload, readCapabilityPayload } from "./definitionPackage.js";

type EditorTab = "structured" | "json";

function defaultPackage(state: StudioState): unknown {
  return state.draft?.package ?? {
    schemaVersion: 1,
    manifest: { key: state.activity.id, title: state.activity.title },
    capabilities: {},
    bindings: [],
  };
}

function defaultText(state: StudioState): string {
  return JSON.stringify(defaultPackage(state), null, 2);
}

export function DefinitionEditor({
  state,
  onChanged,
  readOnly = false,
}: {
  readonly state: StudioState;
  readonly onChanged: () => void;
  readonly readOnly?: boolean;
}) {
  const [tab, setTab] = useState<EditorTab>("structured");
  const tabRefs = useRef<Record<EditorTab, HTMLButtonElement | null>>({
    structured: null,
    json: null,
  });

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: EditorTab): void {
    const order: readonly EditorTab[] = ["structured", "json"];
    const index = order.indexOf(current);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % order.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + order.length) % order.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = order.length - 1;
    else return;
    event.preventDefault();
    const target = order[next] ?? current;
    setTab(target);
    tabRefs.current[target]?.focus();
  }
  const [pkg, setPkg] = useState<unknown>(() => defaultPackage(state));
  const [text, setText] = useState(() => defaultText(state));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(null);
  const [conflict, setConflict] = useState(false);
  const activityIdRef = useRef(state.activity.id);
  const draftRevisionRef = useRef(state.draft?.revision);

  useEffect(() => {
    const reset = (): void => {
      const next = defaultPackage(state);
      setPkg(next);
      setText(JSON.stringify(next, null, 2));
      setJsonError(null);
      setDirty(false);
      setConflict(false);
    };
    if (activityIdRef.current !== state.activity.id) {
      activityIdRef.current = state.activity.id;
      draftRevisionRef.current = state.draft?.revision;
      reset();
      return;
    }
    const revision = state.draft?.revision;
    if (revision !== draftRevisionRef.current) {
      draftRevisionRef.current = revision;
      if (dirty) {
        setConflict(true);
        return;
      }
    }
    if (dirty) return;
    reset();
  }, [state.activity.id, state.draft?.revision, dirty]);

  useEffect(() => {
    if (!dirty || readOnly) return;
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, readOnly]);

  function updatePackage(next: unknown): void {
    setPkg(next);
    setText(JSON.stringify(next, null, 2));
    setJsonError(null);
    setDirty(true);
  }

  function updateText(next: string): void {
    setText(next);
    setDirty(true);
    try {
      setPkg(JSON.parse(next));
      setJsonError(null);
    } catch {
      setJsonError("JSON 格式错误，结构化编辑暂不更新。");
    }
  }

  function focusEditor(): void {
    document.getElementById("definition-editor")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  async function compile(): Promise<void> {
    setBusy(true);
    setError(null);
    setMessage(null);
    setDetails(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("JSON 格式错误，请先修正。");
      setBusy(false);
      return;
    }
    try {
      const result = await compileStudioDefinition(
        state.activity.id,
        crypto.randomUUID(),
        parsed,
        state.draft?.revision,
      );
      setMessage(`编译成功 · ${result.contentHash.slice(0, 12)}…`);
      setDirty(false);
      onChanged();
      focusEditor();
    } catch (caught) {
      setError(apiErrorText(caught, "编译失败，请稍后重试。", "草稿已被更新，请刷新后重新编译。"));
      setDetails(caught instanceof ApiError ? caught.details ?? null : null);
      focusEditor();
    } finally {
      setBusy(false);
    }
  }

  const enabled = state.activity.enabledCapabilities;
  const diagnosticIssues = compileIssues(details);

  return (
    <Card className="studio-editor" id="definition-editor">
      <div className="studio-card-head">
        <div>
          <h2 className="ui-card__title">活动定义</h2>
          <span className="ui-card__description">
            草稿版本 {state.draft?.revision ?? "—"}
            {state.compiled === null ? "" : ` · 已编译 ${state.compiled.contentHash.slice(0, 12)}…`}
            {dirty ? " · 有未保存修改" : ""}
          </span>
        </div>
        <div className="task-actions">
          <Button variant="primary" size="sm" disabled={busy || readOnly} onClick={() => void compile()}>
            {busy ? "正在编译…" : "编译并保存"}
          </Button>
        </div>
      </div>
      {message === null ? null : <p className="form-success" role="status">{message}</p>}
      {conflict ? (
        <p className="ui-field__error" role="alert">
          草稿已被其他操作更新；你的本地修改未被覆盖，请确认后再保存。
        </p>
      ) : null}
      {error === null ? null : (
        <div className="studio-issue" role="alert">
          <p>{error}</p>
          {details === null ? null : diagnosticIssues === null ? (
            <pre>{JSON.stringify(details, null, 2)}</pre>
          ) : (
            <CompileDiagnostics issues={diagnosticIssues} />
          )}
        </div>
      )}
      <div className="studio-tabs" role="tablist" aria-label="定义编辑模式">
        <button
          type="button"
          role="tab"
          id="definition-tab-structured"
          aria-controls="definition-panel-structured"
          className="studio-tab"
          aria-selected={tab === "structured"}
          tabIndex={tab === "structured" ? 0 : -1}
          ref={(node) => { tabRefs.current.structured = node; }}
          onKeyDown={(event) => onTabKeyDown(event, "structured")}
          onClick={() => setTab("structured")}
        >
          结构化
        </button>
        <button
          type="button"
          role="tab"
          id="definition-tab-json"
          aria-controls="definition-panel-json"
          className="studio-tab"
          aria-selected={tab === "json"}
          tabIndex={tab === "json" ? 0 : -1}
          ref={(node) => { tabRefs.current.json = node; }}
          onKeyDown={(event) => onTabKeyDown(event, "json")}
          onClick={() => setTab("json")}
        >
          高级 JSON
        </button>
      </div>
      {tab === "structured" ? (
        <div
          id="definition-panel-structured"
          role="tabpanel"
          aria-labelledby="definition-tab-structured"
          tabIndex={0}
          className="studio-structured"
        >
          {enabled.length === 0 ? (
            <p className="ui-card__description">该活动还没有启用能力，请先用引导模式选择能力。</p>
          ) : (
            enabled.map((capability) => (
              <CapabilityEditor
                key={capability}
                capability={capability}
                payload={readCapabilityPayload(pkg, capability)}
                onChange={(payload) => updatePackage(patchCapabilityPayload(pkg, capability, payload))}
              />
            ))
          )}
        </div>
      ) : (
        <div
          id="definition-panel-json"
          role="tabpanel"
          aria-labelledby="definition-tab-json"
          tabIndex={0}
        >
          <textarea
            className="editor-textarea"
            spellCheck={false}
            value={text}
            onChange={(event) => updateText(event.target.value)}
            aria-label="活动定义 JSON"
          />
          {jsonError === null ? null : (
            <p className="ui-field__error" role="alert">{jsonError}</p>
          )}
          <div className="studio-toolbar">
            <Button
              variant="secondary"
              onClick={() => {
                try {
                  const formatted = JSON.stringify(JSON.parse(text), null, 2);
                  setText(formatted);
                  setJsonError(null);
                } catch {
                  setJsonError("JSON 格式错误，无法格式化。");
                }
              }}
            >
              格式化
            </Button>
          </div>
        </div>
      )}
      <div className="studio-toolbar">
        <Button variant="primary" disabled={busy || readOnly} onClick={() => void compile()}>
          {busy ? "正在编译…" : "编译并保存修改"}
        </Button>
      </div>
      {readOnly ? (
        <p className="ui-card__description">活动已结束或归档，定义只读。</p>
      ) : null}
    </Card>
  );
}
