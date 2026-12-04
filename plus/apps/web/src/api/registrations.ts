import { apiFetch, ApiError, csrfFromCookie } from "./client.js";
import { withVisitor } from "./visitor.js";

export interface PublicActivity {
  readonly id: string;
  readonly publicCode: string;
  readonly title: string;
  readonly status: string;
  readonly registrationEnabled: boolean;
  readonly registrationOpen: boolean;
}

export interface RegistrationState {
  readonly id: string;
  readonly activityId: string;
  readonly participantId: string;
  readonly questionnaireVersion: string;
  readonly questionnaireHash: string;
  readonly status: string;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly revision: number;
  readonly reviewNote?: string;
}

export interface RegistrationFileSlot {
  readonly key: string;
  readonly slot: string;
  readonly purpose: string;
  readonly accepts: readonly string[];
  readonly maxBytes?: number;
}

export interface RegistrationQuestion {
  readonly key: string;
  readonly label: string;
  readonly type: "text" | "file" | "notice";
  readonly required: boolean;
  readonly file?: Omit<RegistrationFileSlot, "key">;
}

export interface RegistrationMaterial {
  readonly id: string;
  readonly questionKey: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly status: string;
  readonly contentReady: boolean;
  readonly revision: number;
}

export interface RegistrationDetail {
  readonly activity: { id: string; title: string; status: string; publicCode: string };
  readonly registration: RegistrationState & { reviewNote?: string };
  readonly questionnaire: {
    readonly version: string;
    readonly questions: readonly RegistrationQuestion[];
    readonly fileSlots: readonly RegistrationFileSlot[];
  };
  readonly materials: readonly RegistrationMaterial[];
}

export async function fetchPublicActivity(publicCode: string): Promise<PublicActivity> {
  return apiFetch<PublicActivity>(`/api/public/activities/${encodeURIComponent(publicCode)}`);
}

export async function fetchMyRegistration(activityId: string): Promise<RegistrationState | null> {
  try {
    return await apiFetch<RegistrationState>(`/api/activities/${activityId}/registrations/mine`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function startRegistration(
  activityId: string,
  commandId: string,
  participantId?: string,
): Promise<RegistrationState> {
  return apiFetch<RegistrationState>(`/api/activities/${activityId}/registrations`, {
    method: "POST",
    headers: { "idempotency-key": commandId },
    body: JSON.stringify(participantId === undefined ? {} : { participantId }),
  });
}

export function fetchRegistrationDetail(
  activityId: string,
  registrationId: string,
): Promise<RegistrationDetail> {
  return apiFetch<RegistrationDetail>(
    `/api/activities/${activityId}/registrations/${registrationId}`,
  );
}

export function saveAnswer(
  activityId: string,
  registrationId: string,
  commandId: string,
  expectedRevision: number,
  questionKey: string,
  value: string,
): Promise<RegistrationState> {
  return apiFetch<RegistrationState>(
    `/api/activities/${activityId}/registrations/${registrationId}/answers`,
    {
      method: "PATCH",
      headers: { "idempotency-key": commandId },
      body: JSON.stringify({ expectedRevision, questionKey, value }),
    },
  );
}

export function submitRegistration(
  activityId: string,
  registrationId: string,
  commandId: string,
  expectedRevision: number,
): Promise<RegistrationState> {
  return apiFetch<RegistrationState>(
    `/api/activities/${activityId}/registrations/${registrationId}/submit`,
    {
      method: "POST",
      headers: { "idempotency-key": commandId },
      body: JSON.stringify({ expectedRevision }),
    },
  );
}

export function uploadMaterialMetadata(
  activityId: string,
  registrationId: string,
  commandId: string,
  input: {
    readonly questionKey: string;
    readonly originalName: string;
    readonly contentType: string;
    readonly byteLength: number;
  },
): Promise<{ readonly id: string }> {
  return apiFetch(
    `/api/activities/${activityId}/registrations/${registrationId}/materials`,
    {
      method: "POST",
      headers: { "idempotency-key": commandId },
      body: JSON.stringify(input),
    },
  );
}

export function uploadMaterialContent(
  activityId: string,
  materialId: string,
  commandId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<unknown> {
  const path = `/api/activities/${encodeURIComponent(activityId)}/materials/${encodeURIComponent(materialId)}/content`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", path);
    const headers = withVisitor({
      "content-type": "application/octet-stream",
      "idempotency-key": commandId,
    });
    const csrf = csrfFromCookie();
    if (csrf !== undefined) headers.set("x-csrf-token", csrf);
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(xhr.responseText === "" ? undefined : JSON.parse(xhr.responseText) as unknown);
        } catch {
          resolve(undefined);
        }
        return;
      }
      let body: { code?: string; message?: string; details?: unknown } = {};
      try {
        body = JSON.parse(xhr.responseText) as typeof body;
      } catch {
        // Non-JSON errors fall back to the status message.
      }
      reject(new ApiError(
        xhr.status,
        body.code ?? "REQUEST_FAILED",
        body.message ?? `上传失败（${xhr.status}）`,
        body.details,
      ));
    };
    xhr.onerror = () => reject(new ApiError(0, "NETWORK", "网络中断，请重新选择文件重试。"));
    xhr.onabort = () => reject(new ApiError(0, "ABORTED", "上传已取消。"));
    xhr.send(file);
  });
}

export type MaterialReviewStatus = "approved" | "needs_supplement";

export function reviewMaterial(
  activityId: string,
  registrationId: string,
  materialId: string,
  commandId: string,
  input: {
    readonly expectedRevision: number;
    readonly status: MaterialReviewStatus;
    readonly note: string;
  },
): Promise<RegistrationMaterial> {
  return apiFetch<RegistrationMaterial>(
    `/api/activities/${encodeURIComponent(activityId)}/registrations/${encodeURIComponent(registrationId)}/materials/${encodeURIComponent(materialId)}/review`,
    {
      method: "POST",
      headers: { "idempotency-key": commandId },
      body: JSON.stringify(input),
    },
  );
}
