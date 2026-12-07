import { randomUUID } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  closeDb,
  createDb,
  getMaterial,
  insertMaterial,
  insertRegistration,
  insertRelease,
  migrate,
} from "@artflow-plus/db";
import type { Database } from "@artflow-plus/db";
import type { ActorContext } from "@artflow-plus/domain";
import {
  createLocalMaterialStorage,
  sweepExpiredMaterialUploadSessions,
  type MaterialStorage,
  type RuntimeDeps,
} from "@artflow-plus/runtime";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { Client } from "pg";
import { Upload } from "tus-js-client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";

const connectionString = process.env.ARTFLOW_PLUS_DATABASE_URL;
if (process.env.REQUIRE_DB === "1" && connectionString === undefined) {
  throw new Error("REQUIRE_DB=1 but ARTFLOW_PLUS_DATABASE_URL is unset.");
}
const schema = `artflow_api_resumable_upload_${Date.now()}_${process.pid}`;

let db: Kysely<Database>;
let admin: Client;
let ownerApp: FastifyInstance;
let outsiderApp: FastifyInstance;
let storage: MaterialStorage;
let materialRoot: string;
let activityId: string;
let registrationId: string;

const owner: ActorContext = {
  actorId: "resumable-owner",
  actorType: "user",
  roles: ["participant"],
  permissions: [],
};
const outsider: ActorContext = {
  actorId: "resumable-outsider",
  actorType: "user",
  roles: ["participant"],
  permissions: [],
};

const questionnaire = {
  schemaVersion: 1,
  version: "v1",
  schemaHash: "resumable-hash",
  questions: [
    {
      key: "audio",
      label: "音频材料",
      type: "file",
      required: true,
      file: { slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 4096 },
    },
  ],
  fileSlots: [{ key: "audio", slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 4096 }],
};

function uploadDeps(actor: ActorContext, materialStorage: MaterialStorage): RuntimeDeps {
  return {
    actor,
    now: () => new Date().toISOString(),
    newEventId: () => randomUUID(),
    materialStorage,
  };
}

function audioBytes(length: number): Buffer {
  const bytes = Buffer.alloc(length);
  bytes.write("ID3", 0, "latin1");
  for (let index = 3; index < length; index += 1) bytes[index] = index % 251;
  return bytes;
}

function sessionUrl(materialId: string, uploadId?: string): string {
  const base = `/api/activities/${activityId}/materials/${materialId}/uploads`;
  return uploadId === undefined ? base : `${base}/${uploadId}`;
}

function locationUploadId(location: string | undefined): string {
  if (location === undefined) throw new Error("missing Location header");
  const uploadId = location.split("/").at(-1);
  if (uploadId === undefined || uploadId === "") throw new Error("invalid Location header");
  return uploadId;
}

async function createStagingMaterial(byteLength = 1024): Promise<string> {
  const id = `mat-${randomUUID()}`;
  await insertMaterial(db, {
    id,
    activityId,
    registrationId,
    questionKey: "audio",
    storageKey: `private/${activityId}/${randomUUID()}`,
    originalName: "demo.mp3",
    contentType: "audio/mpeg",
    byteLength,
    ownerActorId: owner.actorId,
    status: "uploaded",
    reviewNote: "",
    reviewedBy: null,
    reviewedAt: null,
    revision: 0,
    current: false,
    contentReady: false,
  });
  return id;
}

async function createSession(
  app: FastifyInstance,
  materialId: string,
  byteLength = 1024,
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: sessionUrl(materialId),
    headers: {
      "tus-resumable": "1.0.0",
      "upload-length": String(byteLength),
    },
  });
  expect(response.statusCode).toBe(201);
  return locationUploadId(response.headers.location);
}

async function patchChunk(
  app: FastifyInstance,
  materialId: string,
  uploadId: string,
  offset: number,
  bytes: Uint8Array,
) {
  return app.inject({
    method: "PATCH",
    url: sessionUrl(materialId, uploadId),
    headers: {
      "tus-resumable": "1.0.0",
      "upload-offset": String(offset),
      "content-type": "application/offset+octet-stream",
    },
    payload: Buffer.from(bytes),
  });
}

async function sessionStatus(uploadId: string): Promise<string> {
  const row = await db
    .selectFrom("material_upload_session")
    .select("status")
    .where("id", "=", uploadId)
    .executeTakeFirstOrThrow();
  return row.status;
}

describe.skipIf(!connectionString)("resumable material upload", () => {
  beforeAll(async () => {
    if (!connectionString) return;
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    db = createDb({ connectionString, schema });
    await migrate(db);
    materialRoot = await mkdtemp(join(tmpdir(), "artflow-resumable-test-"));
    storage = createLocalMaterialStorage({ root: materialRoot });
    ownerApp = await buildApp({ db, deps: uploadDeps(owner, storage) });
    outsiderApp = await buildApp({ db, deps: uploadDeps(outsider, storage) });
    await Promise.all([ownerApp.ready(), outsiderApp.ready()]);

    activityId = `act-${randomUUID()}`;
    registrationId = `reg-${randomUUID()}`;
    await db.insertInto("activity").values({
      id: activityId,
      public_code: "RESUMABLE-1",
      title: "可续传上传",
      status: "active",
      revision: 1,
      enabled_capabilities: JSON.stringify(["registration", "questionnaire", "materials"]),
      active_definition_version: 1,
    }).execute();
    await insertRelease(db, {
      activityId,
      version: 1,
      contentHash: "resumable-release",
      capabilities: {
        questionnaire: {
          ok: true,
          capabilityKey: "questionnaire",
          contentHash: "q",
          artifact: questionnaire,
        },
        materials: {
          ok: true,
          capabilityKey: "materials",
          contentHash: "m",
          artifact: { schemaVersion: 1, maxBytes: 4096, allowedPurposes: ["audio"] },
        },
      },
      executionPolicy: { declaredScopes: [], conflicts: {}, runtimeContractVersion: 2, commandScopes: {} },
      capabilityVersions: {},
      bindings: [],
      releasedAt: "2026-12-07T10:00:00Z",
      sourceDraftRevision: 1,
    });
    await insertRegistration(db, {
      id: registrationId,
      activityId,
      participantId: owner.actorId,
      questionnaireVersion: "v1",
      questionnaireHash: questionnaire.schemaHash,
      status: "draft",
      answers: { name: "Owner" },
      revision: 1,
    });
  });

  beforeEach(async () => {
    if (!connectionString) return;
    const active = await db
      .selectFrom("material_upload_session")
      .select("temp_path")
      .where("actor_id", "=", owner.actorId)
      .where("status", "in", ["receiving", "finalizing"])
      .execute();
    await db
      .deleteFrom("material_upload_session")
      .where("actor_id", "=", owner.actorId)
      .where("status", "in", ["receiving", "finalizing"])
      .execute();
    for (const row of active) await rm(row.temp_path, { force: true }).catch(() => undefined);
  });

  afterAll(async () => {
    if (!connectionString) return;
    await Promise.all([ownerApp.close(), outsiderApp.close()]);
    await closeDb(db);
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
    await rm(materialRoot, { recursive: true, force: true });
  });

  it("advertises the supported tus surface", async () => {
    const materialId = await createStagingMaterial();
    const response = await ownerApp.inject({ method: "OPTIONS", url: sessionUrl(materialId) });
    expect(response.statusCode).toBe(204);
    expect(response.headers["tus-resumable"]).toBe("1.0.0");
    expect(response.headers["tus-version"]).toBe("1.0.0");
    expect(response.headers["tus-extension"]).toBe("creation,termination");
    expect(response.headers["tus-max-size"]).toBe(String(800 * 1024 * 1024));
  });

  it("shows the unfinished staging material to the participant", async () => {
    const materialId = await createStagingMaterial();
    await createSession(ownerApp, materialId);
    const response = await ownerApp.inject({
      method: "GET",
      url: `/api/activities/${activityId}/registrations/${registrationId}`,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      materials: { id: string; contentReady: boolean }[];
    };
    expect(body.materials).toContainEqual(
      expect.objectContaining({ id: materialId, contentReady: false }),
    );
  });

  it("creates a session and reports its offset", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(204);
    expect(head.headers["upload-offset"]).toBe("0");
    expect(head.headers["upload-length"]).toBe("1024");
    expect(head.headers["cache-control"]).toBe("no-store");
  });

  it("resumes after a duplicate offset and finalizes the material", async () => {
    const materialId = await createStagingMaterial();
    const bytes = audioBytes(1024);
    const uploadId = await createSession(ownerApp, materialId);

    const first = await patchChunk(ownerApp, materialId, uploadId, 0, bytes.subarray(0, 512));
    expect(first.statusCode).toBe(204);
    expect(first.headers["upload-offset"]).toBe("512");

    const duplicate = await patchChunk(ownerApp, materialId, uploadId, 0, bytes.subarray(0, 512));
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.headers["upload-offset"]).toBe("512");

    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.headers["upload-offset"]).toBe("512");

    const second = await patchChunk(ownerApp, materialId, uploadId, 512, bytes.subarray(512));
    expect(second.statusCode).toBe(204);
    expect(second.headers["upload-offset"]).toBe("1024");

    const stored = await getMaterial(db, materialId);
    expect(stored).not.toBeNull();
    expect(stored?.contentReady).toBe(true);
    expect(await storage.read(stored?.storageKey ?? "")).toEqual(bytes);
    expect(await sessionStatus(uploadId)).toBe("completed");
  });

  it("rejects a length that does not match the material", async () => {
    const materialId = await createStagingMaterial();
    const response = await ownerApp.inject({
      method: "POST",
      url: sessionUrl(materialId),
      headers: { "tus-resumable": "1.0.0", "upload-length": "512" },
    });
    expect(response.statusCode).toBe(422);
  });

  it("rejects a chunk that crosses the upload length", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const response = await patchChunk(ownerApp, materialId, uploadId, 0, audioBytes(2048));
    expect(response.statusCode).toBe(413);
    expect(response.headers["upload-offset"]).toBe("0");
  });

  it("hides another actor's session and refuses its creation", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const head = await outsiderApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(404);

    const create = await outsiderApp.inject({
      method: "POST",
      url: sessionUrl(materialId),
      headers: { "tus-resumable": "1.0.0", "upload-length": "1024" },
    });
    expect(create.statusCode).toBe(403);
  });

  it("terminates a session and removes its row", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const response = await ownerApp.inject({
      method: "DELETE",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(response.statusCode).toBe(204);
    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(404);
  });

  it("keeps a completed session readable after its TTL", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const response = await patchChunk(ownerApp, materialId, uploadId, 0, audioBytes(1024));
    expect(response.statusCode).toBe(204);
    expect(await sessionStatus(uploadId)).toBe("completed");

    await db
      .updateTable("material_upload_session")
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where("id", "=", uploadId)
      .execute();
    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(204);
    expect(head.headers["upload-offset"]).toBe("1024");
    expect(await sessionStatus(uploadId)).toBe("completed");
  });

  it("does not delete a finalizing session", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    await db
      .updateTable("material_upload_session")
      .set({ status: "finalizing", received_bytes: 1024 })
      .where("id", "=", uploadId)
      .execute();

    const create = await ownerApp.inject({
      method: "POST",
      url: sessionUrl(materialId),
      headers: { "tus-resumable": "1.0.0", "upload-length": "1024" },
    });
    expect(create.statusCode).toBe(409);

    const terminate = await ownerApp.inject({
      method: "DELETE",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(terminate.statusCode).toBe(409);
    expect(await sessionStatus(uploadId)).toBe("finalizing");
  });

  it("returns 404 when terminating an unknown session", async () => {
    const materialId = await createStagingMaterial();
    const response = await ownerApp.inject({
      method: "DELETE",
      url: sessionUrl(materialId, `upload-${randomUUID()}`),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(response.statusCode).toBe(404);
  });

  it("marks an expired session and refuses to resume it", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    await db
      .updateTable("material_upload_session")
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where("id", "=", uploadId)
      .execute();
    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(404);
    expect(await sessionStatus(uploadId)).toBe("expired");
  });

  it("does not make a material current when its content signature is wrong", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const response = await patchChunk(ownerApp, materialId, uploadId, 0, Buffer.alloc(1024, 1));
    expect(response.statusCode).toBe(422);
    expect(await getMaterial(db, materialId)).toBeNull();
    expect(await sessionStatus(uploadId)).toBe("failed");

    const head = await ownerApp.inject({
      method: "HEAD",
      url: sessionUrl(materialId, uploadId),
      headers: { "tus-resumable": "1.0.0" },
    });
    expect(head.statusCode).toBe(404);
    const retry = await createSession(ownerApp, materialId);
    expect(retry).not.toBe(uploadId);
  });

  it("sweeps an expired session and its staging file", async () => {
    const materialId = await createStagingMaterial();
    const uploadId = await createSession(ownerApp, materialId);
    const row = await db
      .selectFrom("material_upload_session")
      .select("temp_path")
      .where("id", "=", uploadId)
      .executeTakeFirstOrThrow();
    await expect(stat(row.temp_path)).resolves.toMatchObject({ size: 0 });

    await db
      .updateTable("material_upload_session")
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where("id", "=", uploadId)
      .execute();

    const result = await sweepExpiredMaterialUploadSessions(db, { expiredGraceMs: 0 });
    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(
      await db
        .selectFrom("material_upload_session")
        .select("id")
        .where("id", "=", uploadId)
        .executeTakeFirst(),
    ).toBeUndefined();
    await expect(stat(row.temp_path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("limits active uploads per actor", async () => {
    await db
      .deleteFrom("material_upload_session")
      .where("actor_id", "=", owner.actorId)
      .where("status", "in", ["receiving", "finalizing"])
      .execute();
    for (let index = 0; index < 3; index += 1) {
      const materialId = await createStagingMaterial();
      await createSession(ownerApp, materialId);
    }
    const fourth = await createStagingMaterial();
    const response = await ownerApp.inject({
      method: "POST",
      url: sessionUrl(fourth),
      headers: { "tus-resumable": "1.0.0", "upload-length": "1024" },
    });
    expect(response.statusCode).toBe(409);
    await db
      .deleteFrom("material_upload_session")
      .where("actor_id", "=", owner.actorId)
      .where("status", "in", ["receiving", "finalizing"])
      .execute();
  });

  it("completes a chunked upload through tus-js-client", async () => {
    const materialId = await createStagingMaterial();
    const bytes = audioBytes(1024);
    const app = await buildApp({ db, deps: uploadDeps(owner, storage) });
    const baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      await new Promise<void>((resolve, reject) => {
        const upload = new Upload(Buffer.from(bytes), {
          endpoint: `${baseUrl}/api/activities/${activityId}/materials/${materialId}/uploads`,
          uploadSize: bytes.length,
          chunkSize: 256,
          retryDelays: [],
          onError: reject,
          onSuccess: () => resolve(),
        });
        void upload.start();
      });
      const stored = await getMaterial(db, materialId);
      expect(stored?.contentReady).toBe(true);
      expect(await storage.read(stored?.storageKey ?? "")).toEqual(bytes);
    } finally {
      await app.close();
    }
  });
});
