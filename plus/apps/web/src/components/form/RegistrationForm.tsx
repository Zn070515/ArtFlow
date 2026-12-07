import { useEffect, useRef, useState } from "react";

import { ApiError } from "../../api/client.js";
import {
  saveAnswer,
  submitRegistration,
  uploadMaterialContent,
  uploadMaterialMetadata,
  type RegistrationDetail,
} from "../../api/registrations.js";
import {
  startResumableUpload,
  type ResumableUploadJob,
} from "../../api/resumableUpload.js";
import { label, REGISTRATION_STATUS_LABELS } from "../format/labels.js";
import { Button } from "../ui/Button.js";
import { FileMetadataField } from "./FileMetadataField.js";
import { QuestionField } from "./QuestionField.js";

function registrationName(detail: RegistrationDetail): string {
  const name = detail.registration.answers.name;
  return typeof name === "string" && name.trim() !== "" ? name.trim() : "参与者";
}

function initialAnswers(detail: RegistrationDetail): Record<string, string> {
  const values: Record<string, string> = {};
  for (const question of detail.questionnaire.questions) {
    if (question.type !== "text") continue;
    const value = detail.registration.answers[question.key];
    values[question.key] = typeof value === "string" ? value : "";
  }
  return values;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "STALE_REVISION") return "数据已更新，请刷新页面后重试";
    // The API keeps question keys internal; the detail payload carries the
    // participant-facing label so the form never shows an English schema key.
    if (error.code === "INVALID_INPUT" && typeof error.details === "object" && error.details !== null) {
      const label = (error.details as { label?: unknown }).label;
      if (typeof label === "string" && label.trim()) return `请填写「${label.trim()}」`;
    }
    return error.message;
  }
  return "网络或服务暂时不可用，请稍后重试";
}

interface MissingQuestion {
  readonly key: string;
  readonly label: string;
  readonly type: "text" | "file";
}

function missingQuestions(
  detail: RegistrationDetail,
  answers: Readonly<Record<string, string>>,
): MissingQuestion[] {
  const missing: MissingQuestion[] = [];
  for (const question of detail.questionnaire.questions) {
    if (!question.required || question.type === "notice") continue;
    if (question.type === "file") {
      const material = detail.materials.find((item) => item.questionKey === question.key);
      if (material === undefined || !material.contentReady) {
        missing.push({ key: question.key, label: question.label, type: "file" });
      }
      continue;
    }
    if ((answers[question.key] ?? "").trim() === "") {
      missing.push({ key: question.key, label: question.label, type: "text" });
    }
  }
  return missing;
}

function missingMessage(question: MissingQuestion): string {
  return question.type === "file"
    ? `请上传「${question.label}」`
    : `请填写「${question.label}」`;
}

export function RegistrationForm({
  detail,
  showHeader = true,
  onChanged,
}: {
  readonly detail: RegistrationDetail;
  readonly showHeader?: boolean;
  readonly onChanged: () => void;
}) {
  const editable =
    detail.registration.status === "draft" || detail.registration.status === "need_supplement";
  const [answers, setAnswers] = useState<Record<string, string>>(() => initialAnswers(detail));
  const [revision, setRevision] = useState(detail.registration.revision);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState<string | null>(null);
  const [fileProgress, setFileProgress] = useState<Record<string, number | undefined>>({});
  const [uploadState, setUploadState] = useState<{
    readonly questionKey: string;
    readonly paused: boolean;
    readonly resumed: boolean;
    readonly resumable: boolean;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const summaryRef = useRef<HTMLDivElement>(null);
  const lastId = useRef(detail.registration.id);
  const saving = useRef(false);
  const uploadJobs = useRef(new Map<string, ResumableUploadJob>());

  // Leaving the page must not keep an upload running in memory. `preserve`
  // stops the requests but leaves the server session and fingerprint intact.
  useEffect(() => () => {
    for (const job of uploadJobs.current.values()) job.preserve();
    uploadJobs.current.clear();
  }, []);

  useEffect(() => {
    setRevision(detail.registration.revision);
    if (lastId.current !== detail.registration.id) {
      lastId.current = detail.registration.id;
      setAnswers(initialAnswers(detail));
    }
  }, [detail]);

  async function save(quiet = false): Promise<number | null> {
    if (saving.current) return null;
    saving.current = true;
    if (!quiet) {
      setBusy(true);
      setMessage(null);
    }
    setError(null);
    let current = revision;
    try {
      for (const question of detail.questionnaire.questions) {
        if (question.type !== "text") continue;
        const value = answers[question.key] ?? "";
        const raw = detail.registration.answers[question.key];
        const serverValue = typeof raw === "string" ? raw : "";
        if (value === serverValue) continue;
        const saved = await saveAnswer(
          detail.activity.id,
          detail.registration.id,
          crypto.randomUUID(),
          current,
          question.key,
          value,
        );
        current = saved.revision;
        setRevision(current);
      }
      if (!quiet) setMessage("草稿已保存");
      onChanged();
      return current;
    } catch (caught) {
      setError(messageFor(caught));
      return null;
    } finally {
      saving.current = false;
      if (!quiet) setBusy(false);
    }
  }

  // Debounced draft save: typing survives a tab close without forcing the
  // participant to press "保存草稿" after every field.
  useEffect(() => {
    if (!editable || saving.current) return;
    const changed = detail.questionnaire.questions.some((question) => {
      if (question.type !== "text") return false;
      const raw = detail.registration.answers[question.key];
      const serverValue = typeof raw === "string" ? raw : "";
      return (answers[question.key] ?? "") !== serverValue;
    });
    if (!changed) return;
    let cancelled = false;
    const attempt = (): void => {
      if (cancelled) return;
      if (saving.current) {
        window.setTimeout(attempt, 600);
        return;
      }
      void save(true);
    };
    const timer = window.setTimeout(attempt, 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [answers, detail, editable]);

  function focusQuestion(key: string): void {
    const field = document.getElementById(`question-${key}`);
    field?.scrollIntoView?.({ block: "center" });
    field?.focus();
  }

  function clearFieldError(key: string): void {
    setFieldErrors((current) => {
      if (current[key] === undefined) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function submit(): Promise<void> {
    // Validate all required fields before touching the server. GOV.UK style:
    // one summary at the top, the same message next to each field, focus on
    // the summary rather than silently jumping to the first invalid control.
    const missing = missingQuestions(detail, answers);
    if (missing.length > 0) {
      setFieldErrors(
        Object.fromEntries(missing.map((question) => [question.key, missingMessage(question)])),
      );
      setError(null);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setFieldErrors({});
    const current = await save();
    if (current === null) return;
    setBusy(true);
    setError(null);
    try {
      await submitRegistration(
        detail.activity.id,
        detail.registration.id,
        crypto.randomUUID(),
        current,
      );
      setMessage("报名已提交，等待主办方审核；审核结果会显示在本页。");
      onChanged();
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setBusy(false);
    }
  }

  async function upload(questionKey: string, file: File): Promise<void> {
    const previous = uploadJobs.current.get(questionKey);
    if (previous !== undefined) await previous.cancel();
    setFileBusy(questionKey);
    setFileProgress((current) => ({ ...current, [questionKey]: 0 }));
    setError(null);
    try {
      const staging = detail.materials.find(
        (material) => material.questionKey === questionKey && !material.contentReady,
      );
      const contentType = file.type || "application/octet-stream";
      // A reloading participant sees the unfinished staging row, so reusing
      // its id lets the saved tus URL resume instead of starting over.
      const materialId =
        staging !== undefined &&
        staging.originalName === file.name &&
        staging.byteLength === file.size &&
        staging.contentType === contentType
          ? staging.id
          : (await uploadMaterialMetadata(
            detail.activity.id,
            detail.registration.id,
            crypto.randomUUID(),
            {
              questionKey,
              originalName: file.name,
              contentType,
              byteLength: file.size,
            },
          )).id;
      const job = await startResumableUpload({
        activityId: detail.activity.id,
        questionKey,
        materialId,
        file,
        onProgress: (percent) =>
          setFileProgress((current) => ({ ...current, [questionKey]: percent })),
        onStateChange: (state) =>
          setUploadState((current) =>
            current !== null && current.questionKey === questionKey
              ? { ...current, ...state }
              : current,
          ),
        fallback: async (onProgress) => {
          await uploadMaterialContent(
            detail.activity.id,
            materialId,
            crypto.randomUUID(),
            file,
            onProgress,
          );
        },
      });
      uploadJobs.current.set(questionKey, job);
      setUploadState({
        questionKey,
        paused: false,
        resumed: job.resumed,
        resumable: job.resumable,
      });
      try {
        await job.done;
        if (job.cancelled) {
          setMessage("已取消上传");
        } else {
          setMessage("材料已上传");
          clearFieldError(questionKey);
          onChanged();
        }
      } catch (caught) {
        setError(`上传失败，请重新选择文件重试：${messageFor(caught)}`);
      }
    } catch (caught) {
      setError(`上传失败，请重新选择文件重试：${messageFor(caught)}`);
    } finally {
      uploadJobs.current.delete(questionKey);
      setUploadState(null);
      setFileBusy(null);
      setFileProgress((current) => ({ ...current, [questionKey]: undefined }));
    }
  }

  function pauseUpload(questionKey: string): void {
    const job = uploadJobs.current.get(questionKey);
    if (job === undefined || !job.resumable) return;
    job.pause();
    setUploadState((current) =>
      current !== null && current.questionKey === questionKey
        ? { ...current, paused: true }
        : current,
    );
  }

  function resumeUpload(questionKey: string): void {
    const job = uploadJobs.current.get(questionKey);
    if (job === undefined || !job.resumable) return;
    job.resume();
    setUploadState((current) =>
      current !== null && current.questionKey === questionKey
        ? { ...current, paused: false }
        : current,
    );
  }

  function cancelUpload(questionKey: string): void {
    void uploadJobs.current.get(questionKey)?.cancel();
  }

  return (
    <section className="registration-workspace">
      {showHeader ? (
        <header className="registration-header">
          <div>
            <h1 className="ui-page-title">{detail.activity.title}</h1>
            <p className="ui-page-meta">参与者 {registrationName(detail)}</p>
          </div>
          <span className={`status-badge status-${detail.registration.status}`}>
            {label(REGISTRATION_STATUS_LABELS, detail.registration.status)}
          </span>
        </header>
      ) : null}
      {showHeader ? null : (
        <div className="registration-header registration-header-compact">
          <span className={`status-badge status-${detail.registration.status}`}>
            {label(REGISTRATION_STATUS_LABELS, detail.registration.status)}
          </span>
        </div>
      )}
      {detail.registration.reviewNote?.trim() ? (
        <p className="review-note">审核意见：{detail.registration.reviewNote}</p>
      ) : null}
      {error === null ? null : (
        <p className="ui-field__error form-error-banner" role="alert">{error}</p>
      )}
      {Object.keys(fieldErrors).length === 0 ? null : (
        <div
          className="form-error-summary"
          role="alert"
          aria-label="表单错误摘要"
          tabIndex={-1}
          ref={summaryRef}
        >
          <h2 className="form-error-summary__title">请检查以下问题</h2>
          <ul>
            {detail.questionnaire.questions
              .filter((question) => fieldErrors[question.key] !== undefined)
              .map((question) => (
                <li key={question.key}>
                  <a
                    href={`#question-${question.key}`}
                    onClick={(event) => {
                      event.preventDefault();
                      focusQuestion(question.key);
                    }}
                  >
                    {fieldErrors[question.key]}
                  </a>
                </li>
              ))}
          </ul>
        </div>
      )}
      <p className="ui-field__hint">带 * 的为必填项</p>
      <div className="registration-question-grid">
        {detail.questionnaire.questions.map((question) => {
          if (question.type === "file") {
            return (
              <FileMetadataField
                key={question.key}
                question={question}
                material={detail.materials.find((material) => material.questionKey === question.key)}
                disabled={!editable}
                busy={fileBusy === question.key}
                progress={fileProgress[question.key]}
                error={fieldErrors[question.key]}
                uploadState={
                  uploadState !== null && uploadState.questionKey === question.key
                    ? uploadState
                    : null
                }
                onPause={() => pauseUpload(question.key)}
                onResume={() => resumeUpload(question.key)}
                onCancel={() => cancelUpload(question.key)}
                onFile={(file) => {
                  void upload(question.key, file);
                }}
              />
            );
          }
          return (
            <QuestionField
              key={question.key}
              question={question}
              value={answers[question.key] ?? ""}
              disabled={!editable || busy}
              error={fieldErrors[question.key]}
              onChange={(value) => {
                setAnswers((current) => ({ ...current, [question.key]: value }));
                if (value.trim() !== "") clearFieldError(question.key);
              }}
            />
          );
        })}
      </div>
      {message === null ? null : <p className="form-success" aria-live="polite">{message}</p>}
      {editable ? (
        <div className="form-actions registration-actions">
          <Button variant="secondary" disabled={busy} onClick={() => void save()}>
            保存草稿
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void submit()}>
            提交报名
          </Button>
        </div>
      ) : (
        <p className="auth-loading">报名已锁定，不能继续编辑；审核结果会显示在本页。</p>
      )}
    </section>
  );
}
