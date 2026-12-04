import { readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";

import { receiveUpload, removeUpload } from "../src/http/upload.js";

describe("streaming upload receiver", () => {
  it("writes a bounded temporary file and reports its size", async () => {
    const upload = await receiveUpload(
      Readable.from([Buffer.alloc(5), Buffer.alloc(7)]),
      20,
    );
    try {
      expect(upload.size).toBe(12);
      expect((await stat(upload.path)).size).toBe(12);
      expect((await readFile(upload.path)).length).toBe(12);
    } finally {
      await removeUpload(upload);
    }
    await expect(stat(upload.path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("rejects a stream that crosses the ceiling", async () => {
    await expect(receiveUpload(Readable.from([Buffer.alloc(11)]), 10)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("removes the temporary file when the client aborts", async () => {
    const before = new Set((await readdir(tmpdir())).filter((name) => name.startsWith("artflow-upload-")));
    const broken = new Readable({
      read() {
        this.destroy(new Error("client aborted"));
      },
    });
    await expect(receiveUpload(broken, 1024)).rejects.toThrow("client aborted");
    const after = new Set((await readdir(tmpdir())).filter((name) => name.startsWith("artflow-upload-")));
    expect([...after].filter((name) => !before.has(name))).toEqual([]);
  });
});
