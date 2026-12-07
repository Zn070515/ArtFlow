import { describe, expect, it } from "vitest";

import { ApiError } from "./client.js";
import { uploadChunkSize, uploadError, uploadFingerprint } from "./resumableUpload.js";

function tusError(status: number): Error {
  return Object.assign(new Error("tus"), {
    originalResponse: { getStatus: () => status },
  });
}

describe("resumable upload helpers", () => {
  it("keeps small files at four chunks and caps large files at 8 MiB", () => {
    expect(uploadChunkSize(1024)).toBe(256 * 1024);
    expect(uploadChunkSize(4 * 1024 * 1024)).toBe(1024 * 1024);
    expect(uploadChunkSize(800 * 1024 * 1024)).toBe(8 * 1024 * 1024);
  });

  it("scopes the fingerprint to an activity and question", () => {
    const file = { name: "demo.mp3", size: 1024, lastModified: 7, type: "audio/mpeg" };
    const first = uploadFingerprint("activity-1", "audio", file);
    const otherActivity = uploadFingerprint("activity-2", "audio", file);
    const otherQuestion = uploadFingerprint("activity-1", "video", file);
    expect(first).not.toBe(otherActivity);
    expect(first).not.toBe(otherQuestion);
    expect(first).toContain("demo.mp3");
  });

  it("maps stale sessions and conflicts to actionable errors", () => {
    expect(uploadError(tusError(404))).toMatchObject({
      status: 404,
      code: "UPLOAD_EXPIRED",
    });
    expect(uploadError(tusError(409))).toMatchObject({
      status: 409,
      code: "UPLOAD_CONFLICT",
    });
    expect(uploadError(tusError(413))).toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
    expect(uploadError(new Error("offline"))).toBeInstanceOf(ApiError);
  });
});
