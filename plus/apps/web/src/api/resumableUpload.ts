import { ApiError, csrfFromCookie } from "./client.js";
import { withVisitor } from "./visitor.js";

export interface ResumableUploadJob {
  readonly done: Promise<void>;
  readonly resumed: boolean;
  readonly resumable: boolean;
  readonly cancelled: boolean;
  pause(): void;
  resume(): void;
  cancel(): Promise<void>;
  /** Stop without terminating the server session; used when the view unmounts. */
  preserve(): void;
}

export interface StartResumableUploadInput {
  readonly activityId: string;
  readonly questionKey: string;
  readonly materialId: string;
  readonly file: File;
  readonly onProgress: (percent: number) => void;
  /** Reports a resume/fallback transition after the initial job was returned. */
  readonly onStateChange?: (state: {
    readonly resumed: boolean;
    readonly resumable: boolean;
  }) => void;
  /**
   * Used when the server predates the tus endpoints (rolling upgrade). The
   * callback performs the legacy single PUT; it cannot be paused or resumed.
   */
  readonly fallback?: (onProgress: (percent: number) => void) => Promise<void>;
}

/** Four chunks per file for small files, capped at 8 MiB for the 800 MiB case. */
export function uploadChunkSize(fileSize: number): number {
  const target = Math.ceil(fileSize / 4);
  return Math.min(8 * 1024 * 1024, Math.max(256 * 1024, target));
}

export function uploadFingerprint(
  activityId: string,
  questionKey: string,
  file: Pick<File, "name" | "size" | "lastModified" | "type">,
): string {
  return `${activityId}|${questionKey}|${file.name}|${file.size}|${file.lastModified}|${file.type}`;
}

function requestHeaders(): Record<string, string> {
  const headers = withVisitor({});
  const csrf = csrfFromCookie();
  if (csrf !== undefined) headers.set("x-csrf-token", csrf);
  return Object.fromEntries(headers.entries());
}

function responseStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const response = (error as { originalResponse?: { getStatus?: () => number } | null })
    .originalResponse;
  if (response === null || response === undefined || typeof response.getStatus !== "function") {
    return null;
  }
  return response.getStatus();
}

export function uploadError(error: unknown): ApiError {
  const status = responseStatus(error);
  if (status === 404 || status === 410) {
    return new ApiError(status, "UPLOAD_EXPIRED", "上传会话已过期，请重新选择文件重试。", undefined);
  }
  if (status === 409) {
    return new ApiError(status, "UPLOAD_CONFLICT", "上传状态已变化，请刷新后重试。", undefined);
  }
  if (status === 413) {
    return new ApiError(status, "PAYLOAD_TOO_LARGE", "上传内容超过服务器允许的大小。", undefined);
  }
  if (status === 403) {
    return new ApiError(status, "FORBIDDEN", "当前账号不能上传这个材料。", undefined);
  }
  if (status !== null && status >= 500) {
    return new ApiError(status, "UPLOAD_FAILED", "服务器暂时无法保存材料，请稍后重试。", undefined);
  }
  return new ApiError(status ?? 0, "UPLOAD_FAILED", "上传中断，请重试；已上传的部分会保留。", undefined);
}

type TusUpload = import("tus-js-client").Upload;
type TusError = Parameters<NonNullable<import("tus-js-client").UploadOptions["onError"]>>[0];

/**
 * Starts a tus upload, or resumes the previous one for this activity/question
 * and file. The returned job owns pause/resume/cancel; `done` resolves on
 * success, cancellation or view teardown, and rejects with an ApiError on a
 * real failure.
 */
export async function startResumableUpload(
  input: StartResumableUploadInput,
): Promise<ResumableUploadJob> {
  const { Upload } = await import("tus-js-client");
  const endpoint = `/api/activities/${encodeURIComponent(input.activityId)}/materials/${encodeURIComponent(input.materialId)}/uploads`;
  const headers = requestHeaders();
  let active: TusUpload | null = null;
  let settled = false;
  let cancelled = false;
  let resumed = false;
  let resumable = true;
  let resolveDone: () => void = () => undefined;
  let rejectDone: (error: unknown) => void = () => undefined;
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const options = {
    endpoint,
    uploadSize: input.file.size,
    chunkSize: uploadChunkSize(input.file.size),
    retryDelays: [0, 1000, 3000, 5000, 10000],
    headers,
    fingerprint: (file: File) =>
      Promise.resolve(uploadFingerprint(input.activityId, input.questionKey, file)),
    removeFingerprintOnSuccess: true,
    onProgress: (sent: number, total: number) => {
      input.onProgress(total <= 0 ? 0 : Math.round((sent / total) * 100));
    },
    onSuccess: () => {
      if (settled) return;
      settled = true;
      resolveDone();
    },
    onError: (error: TusError) => {
      handleError(error);
    },
  };

  function startFresh(): void {
    const upload = new Upload(input.file, options);
    active = upload;
    upload.start();
  }

  function settleError(error: unknown): void {
    if (settled) return;
    settled = true;
    rejectDone(uploadError(error));
  }

  function handleError(error: TusError): void {
    if (cancelled) {
      if (!settled) {
        settled = true;
        resolveDone();
      }
      return;
    }
    const status = responseStatus(error);
    if (!settled && resumed && (status === 404 || status === 410)) {
      // The saved URL points at an expired or garbage-collected session.
      // Reuse the same material with a brand-new session.
      resumed = false;
      input.onProgress(0);
      input.onStateChange?.({ resumed: false, resumable });
      startFresh();
      return;
    }
    if (
      !settled &&
      input.fallback !== undefined &&
      status !== null &&
      (status === 404 || status === 405 || status === 501) &&
      active?.url == null
    ) {
      // An older API has no tus collection endpoint. Fall back to the single
      // PUT so a rolling upgrade does not break uploads.
      resumable = false;
      input.onStateChange?.({ resumed: false, resumable: false });
      void input
        .fallback(input.onProgress)
        .then(() => {
          if (settled) return;
          settled = true;
          resolveDone();
        })
        .catch((fallbackError: unknown) => {
          settleError(fallbackError);
        });
      return;
    }
    settleError(error);
  }

  const probe = new Upload(input.file, options);
  let previous: Awaited<ReturnType<TusUpload["findPreviousUploads"]>> = [];
  try {
    previous = await probe.findPreviousUploads();
  } catch {
    previous = [];
  }
  const candidates = previous
    .filter((entry) => entry.size === null || entry.size === input.file.size)
    .sort((left, right) => Date.parse(right.creationTime) - Date.parse(left.creationTime));

  if (candidates.length > 0) {
    resumed = true;
    probe.resumeFromPreviousUpload(candidates[0]!);
    active = probe;
    probe.start();
  } else {
    startFresh();
  }

  return {
    done,
    get resumed() {
      return resumed;
    },
    get resumable() {
      return resumable;
    },
    get cancelled() {
      return cancelled;
    },
    pause(): void {
      void active?.abort(false);
    },
    resume(): void {
      active?.start();
    },
    async cancel(): Promise<void> {
      if (settled) return;
      cancelled = true;
      if (active?.url != null) {
        await active.abort(true).catch(() => undefined);
      } else {
        await active?.abort(false).catch(() => undefined);
      }
      if (!settled) {
        settled = true;
        resolveDone();
      }
    },
    preserve(): void {
      if (settled) return;
      cancelled = true;
      settled = true;
      void active?.abort(false).catch(() => undefined);
      resolveDone();
    },
  };
}
