import type { RegistrationMaterial, RegistrationQuestion } from "../../api/registrations.js";
import { Button } from "../ui/Button.js";

function formatProgress(percent: number): string {
  return `${Math.min(100, Math.max(0, percent))}%`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface FileUploadState {
  readonly paused: boolean;
  readonly resumed: boolean;
  readonly resumable: boolean;
}

export function FileMetadataField({
  question,
  material,
  disabled,
  busy,
  progress,
  error,
  uploadState,
  onPause,
  onResume,
  onCancel,
  onFile,
}: {
  readonly question: RegistrationQuestion;
  readonly material: RegistrationMaterial | undefined;
  readonly disabled: boolean;
  readonly busy: boolean;
  readonly progress?: number | null;
  readonly error?: string;
  readonly uploadState: FileUploadState | null;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onCancel: () => void;
  readonly onFile: (file: File) => void;
}) {
  const inputId = `question-${question.key}`;
  const percent = progress ?? 0;
  const statusText =
    uploadState === null
      ? "正在准备上传…"
      : uploadState.paused
        ? `已暂停 · ${formatProgress(percent)}`
        : uploadState.resumed && percent === 0
          ? "继续上次上传…"
          : `正在上传… ${formatProgress(percent)}`;

  return (
    <div
      className={`field question question-file question-full-row${error === undefined ? "" : " ui-field--error"}`}
    >
      <span className="question-label">
        {question.label}
        {question.required ? <em className="required-mark"> *</em> : null}
      </span>
      <input
        className={material === undefined ? "ui-input" : "sr-only"}
        id={inputId}
        name={question.key}
        type="file"
        accept={question.file?.accepts.join(",")}
        disabled={disabled || busy}
        aria-label={question.label}
        aria-required={question.required}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : `${inputId}-error`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) onFile(file);
          event.target.value = "";
        }}
      />
      {error === undefined ? null : (
        <p id={`${inputId}-error`} className="ui-field__error" role="alert">
          {error}
        </p>
      )}
      {busy ? (
        <>
          <div className="file-upload-actions">
            <span className="ui-button ui-button--secondary ui-button--sm" aria-live="polite">
              {statusText}
            </span>
            {uploadState === null ? null : (
              <>
                {uploadState.resumable ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={uploadState.paused ? onResume : onPause}
                  >
                    {uploadState.paused ? "继续" : "暂停"}
                  </Button>
                ) : null}
                <Button size="sm" variant="danger" onClick={onCancel}>
                  取消
                </Button>
              </>
            )}
          </div>
          {progress === undefined || progress === null ? null : (
            <progress
              className="file-progress"
              aria-label={`${question.label}上传进度`}
              value={Math.min(100, Math.max(0, progress))}
              max={100}
            />
          )}
        </>
      ) : material === undefined ? null : (
        <>
          {disabled ? null : (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => document.getElementById(inputId)?.click()}
            >
              重新选择文件
            </Button>
          )}
          <p className={material.contentReady ? "file-meta" : "file-warning"}>
            {material.contentReady ? "已上传" : "字节尚未保存"}：{material.originalName} ·{" "}
            {formatBytes(material.byteLength)}
          </p>
        </>
      )}
    </div>
  );
}
