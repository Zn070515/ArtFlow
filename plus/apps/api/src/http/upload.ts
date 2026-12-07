import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DomainError } from "@artflow-plus/domain";

export interface ReceivedUpload {
  readonly path: string;
  readonly size: number;
}

/**
 * Receives a raw upload into a temporary file. Memory stays bounded by the
 * stream's high-water mark even at the 800 MiB ceiling; the caller removes the
 * file after the command either adopts or rejects it.
 */
export async function receiveUpload(stream: Readable, maxBytes: number): Promise<ReceivedUpload> {
  const path = join(tmpdir(), `artflow-upload-${randomUUID()}`);
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) {
        callback(new DomainError(
          "PAYLOAD_TOO_LARGE",
          `The upload exceeds the ${maxBytes}-byte material ceiling.`,
        ));
        return;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(stream, counter, createWriteStream(path));
    return { path, size };
  } catch (error) {
    await rm(path, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function removeUpload(upload: ReceivedUpload): Promise<void> {
  await rm(upload.path, { force: true }).catch(() => undefined);
}

/**
 * Buffers one resumable-upload chunk. The ceiling is the server's chunk limit,
 * not the 800 MiB material ceiling, so a single PATCH stays bounded in memory.
 */
export async function readBoundedBody(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string | Uint8Array);
    size += buffer.byteLength;
    if (size > maxBytes) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        `The upload chunk exceeds the ${maxBytes}-byte limit.`,
      );
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}
