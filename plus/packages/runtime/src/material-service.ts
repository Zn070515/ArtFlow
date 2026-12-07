import type { Database, StoredMaterial } from "@artflow-plus/db";
import {
  getActivityForUpdate,
  findReleaseByQuestionnaireHash,
  activateMaterialContent,
  deleteMaterialRow,
  getCurrentMaterialForUpdate,
  getMaterial,
  getMaterialByIdForUpdate,
  getMaterialForUpdate,
  listStaleMaterialStagingForUpdate,
  getRegistration,
  getRegistrationForUpdate,
  getRelease,
  insertMaterial,
  retireCurrentMaterial,
  updateMaterialCheckStatus,
  updateMaterialReview,
} from "@artflow-plus/db";
import type {
  CompiledMaterialsArtifact,
  CompiledQuestionnaireArtifact,
  QuestionnaireFileSlot,
} from "@artflow-plus/domain";
import {
  canActFor,
  DomainError,
  MAX_MATERIAL_UPLOAD_BYTES,
  requirePermission,
} from "@artflow-plus/domain";
import { open } from "node:fs/promises";
import type { Kysely } from "kysely";

import { executeCommand, type CommandOutcome } from "./command.js";
import { runtimeActor, type RuntimeDeps } from "./deps.js";
import { appendEngineEvent } from "./events.js";
import { idFromCommand } from "./hash.js";
import type { MaterialStorage } from "./material-storage.js";

function requireActive(activity: { readonly status: string }): void {
  if (activity.status !== "active") {
    throw new DomainError("ACTIVITY_NOT_ACTIVE", "Material commands require an active activity.");
  }
}

function artifact<T>(
  activity: { readonly enabledCapabilities: readonly string[] },
  release: { readonly capabilities: Readonly<Record<string, { readonly ok: true; readonly artifact: unknown }>> },
  key: string,
): T {
  if (!activity.enabledCapabilities.includes(key)) {
    throw new DomainError("CAPABILITY_NOT_ENABLED", `Capability ${key} is not enabled on this activity.`);
  }
  return releaseArtifact<T>(release, key);
}

function releaseArtifact<T>(
  release: { readonly capabilities: Readonly<Record<string, { readonly ok: true; readonly artifact: unknown }>> },
  key: string,
): T {
  const plan = release.capabilities[key];
  if (plan === undefined || plan.ok !== true) {
    throw new DomainError("RELEASE_SNAPSHOT_INCOMPLETE", `Release is missing the ${key} snapshot.`);
  }
  return plan.artifact as T;
}

async function releasedMaterialRules(
  trx: Kysely<Database>,
  activity: { readonly id: string; readonly activeDefinitionVersion: number; readonly enabledCapabilities: readonly string[] },
  questionnaireHash?: string,
): Promise<{ readonly questionnaire: CompiledQuestionnaireArtifact; readonly materials: CompiledMaterialsArtifact }> {
  const release = questionnaireHash === undefined
    ? await getRelease(trx, activity.id, activity.activeDefinitionVersion)
    : await findReleaseByQuestionnaireHash(trx, activity.id, questionnaireHash);
  if (release === null) throw new DomainError("VERSION_NOT_RELEASED", "The registration questionnaire snapshot is no longer available.");
  return {
    questionnaire: questionnaireHash === undefined
      ? artifact<CompiledQuestionnaireArtifact>(activity, release, "questionnaire")
      : releaseArtifact<CompiledQuestionnaireArtifact>(release, "questionnaire"),
    materials: questionnaireHash === undefined
      ? artifact<CompiledMaterialsArtifact>(activity, release, "materials")
      : releaseArtifact<CompiledMaterialsArtifact>(release, "materials"),
  };
}

function fileSlotFor(
  questionnaire: CompiledQuestionnaireArtifact,
  questionKey: string,
): QuestionnaireFileSlot & { readonly key: string } {
  const slot = questionnaire.fileSlots.find((candidate) => candidate.key === questionKey);
  if (slot === undefined) {
    throw new DomainError("QUESTION_UNKNOWN", `Question ${questionKey} is not a file slot in the released questionnaire.`);
  }
  return slot;
}

function validateMaterial(
  slot: QuestionnaireFileSlot & { readonly key: string },
  rules: CompiledMaterialsArtifact,
  input: { readonly originalName: string; readonly byteLength: number; readonly contentType: string },
): void {
  if (!input.originalName.trim() || !input.contentType.trim() || !Number.isInteger(input.byteLength) || input.byteLength < 0) {
    throw new DomainError("INVALID_INPUT", "Material metadata is invalid.");
  }
  if (input.byteLength > rules.maxBytes || (slot.maxBytes !== undefined && input.byteLength > slot.maxBytes)) {
    throw new DomainError("MATERIAL_NOT_ALLOWED", "The material exceeds the released size limit.");
  }
  if (!rules.allowedPurposes.includes(slot.purpose)) {
    throw new DomainError("MATERIAL_NOT_ALLOWED", `Purpose ${slot.purpose} is not allowed by the released materials policy.`);
  }
  const lowerName = input.originalName.toLowerCase();
  if (!slot.accepts.some((extension) => lowerName.endsWith(extension.toLowerCase()))) {
    throw new DomainError("MATERIAL_NOT_ALLOWED", "The material extension is not accepted by the released questionnaire.");
  }
}

function bytesAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.byteLength < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function bytesIn(bytes: Uint8Array, offset: number, values: readonly number[]): boolean {
  if (bytes.byteLength < offset + values.length) return false;
  return values.every((value, index) => bytes[offset + index] === value);
}

type MaterialCategory = "audio" | "video" | "image" | "document";

const EXTENSION_CATEGORIES: Readonly<Record<string, MaterialCategory>> = {
  ".aac": "audio",
  ".flac": "audio",
  ".m4a": "audio",
  ".mp3": "audio",
  ".oga": "audio",
  ".ogg": "audio",
  ".opus": "audio",
  ".wav": "audio",
  ".avi": "video",
  ".m4v": "video",
  ".mkv": "video",
  ".mov": "video",
  ".mp4": "video",
  ".webm": "video",
  ".gif": "image",
  ".jpeg": "image",
  ".jpg": "image",
  ".png": "image",
  ".webp": "image",
  ".doc": "document",
  ".docx": "document",
  ".pdf": "document",
  ".ppt": "document",
  ".pptx": "document",
  ".xls": "document",
  ".xlsx": "document",
};

function categoryFromExtension(extension: string): MaterialCategory | null {
  return EXTENSION_CATEGORIES[extension.toLowerCase()] ?? null;
}

function purposeCategory(purpose: string): MaterialCategory | null {
  if (purpose === "accompaniment" || purpose.includes("audio")) return "audio";
  if (purpose === "work" || purpose.includes("video")) return "video";
  if (purpose === "photo" || purpose.includes("image")) return "image";
  if (purpose === "pdf" || purpose.includes("document")) return "document";
  return null;
}

/**
 * The slot's extension list is the participant-facing contract. A mixed slot
 * such as [".mp4", ".jpg"] must accept both categories; purpose alone would
 * reject the JPEG. Purpose is only a fallback for slots whose extensions we
 * cannot classify.
 */
function allowedCategories(slot: QuestionnaireFileSlot): ReadonlySet<MaterialCategory> {
  const categories = new Set<MaterialCategory>();
  for (const extension of slot.accepts) {
    const category = categoryFromExtension(extension);
    if (category !== null) categories.add(category);
  }
  if (categories.size === 0) {
    const fallback = purposeCategory(slot.purpose);
    if (fallback !== null) categories.add(fallback);
  }
  return categories;
}

function matchesCategory(bytes: Uint8Array, category: MaterialCategory): boolean {
  if (category === "audio") {
    return bytesAt(bytes, 0, "ID3") ||
      (bytes[0] === 0xff && bytes[1] !== undefined && (bytes[1] & 0xe0) === 0xe0) ||
      bytesAt(bytes, 0, "OggS") ||
      bytesAt(bytes, 0, "fLaC") ||
      (bytesAt(bytes, 0, "RIFF") && bytesAt(bytes, 8, "WAVE")) ||
      bytesAt(bytes, 4, "ftyp");
  }
  if (category === "video") {
    return bytesAt(bytes, 4, "ftyp") ||
      (bytesAt(bytes, 0, "RIFF") && bytesAt(bytes, 8, "AVI ")) ||
      bytesIn(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3]);
  }
  if (category === "image") {
    return bytesIn(bytes, 0, [0x89, 0x50, 0x4e, 0x47]) ||
      bytesIn(bytes, 0, [0xff, 0xd8, 0xff]) ||
      bytesAt(bytes, 0, "GIF8") ||
      (bytesAt(bytes, 0, "RIFF") && bytesAt(bytes, 8, "WEBP"));
  }
  // PDF, OOXML (ZIP) and legacy Office (OLE) all count as documents.
  return bytesAt(bytes, 0, "%PDF") ||
    bytesIn(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) ||
    bytesIn(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0]);
}

/**
 * Fails closed: a slot with no classifiable extension and no known purpose is
 * rejected instead of accepting every file. Exported for the content-rule tests.
 */
export function matchesSlotContent(
  bytes: Uint8Array,
  slot: QuestionnaireFileSlot,
): boolean {
  const categories = allowedCategories(slot);
  if (categories.size === 0) return false;
  for (const category of categories) {
    if (matchesCategory(bytes, category)) return true;
  }
  return false;
}

export interface UploadMaterialInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly registrationId: string;
  readonly questionKey: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly byteLength: number;
}

export async function uploadMaterial(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: UploadMaterialInput,
): Promise<CommandOutcome<StoredMaterial>> {
  const actor = runtimeActor(deps);
  return executeCommand(
    db,
    {
      commandId: input.commandId,
      activityId: input.activityId,
      capability: "materials",
      commandType: "materials.upload",
      actor,
      payload: {
        registrationId: input.registrationId,
        questionKey: input.questionKey,
        originalName: input.originalName,
        contentType: input.contentType,
        byteLength: input.byteLength,
      },
    },
    async (trx) => {
      const activity = await getActivityForUpdate(trx, input.activityId);
      if (activity === null) throw new DomainError("NOT_FOUND", `Activity ${input.activityId} was not found.`);
      requireActive(activity);
      const registration = await getRegistrationForUpdate(trx, input.registrationId);
      if (registration === null) throw new DomainError("NOT_FOUND", `Registration ${input.registrationId} was not found.`);
      if (registration.activityId !== input.activityId) throw new DomainError("CROSS_ACTIVITY", "The registration belongs to another activity.");
      if (!canActFor(actor, registration.participantId, "materials.manage")) {
        throw new DomainError("FORBIDDEN", "The actor cannot upload material for this registration.");
      }
      const { questionnaire, materials } = await releasedMaterialRules(trx, activity, registration.questionnaireHash);
      const slot = fileSlotFor(questionnaire, input.questionKey);
      validateMaterial(slot, materials, input);
      const now = deps.now();
      const material: StoredMaterial = {
        id: idFromCommand("mat", input.commandId),
        activityId: input.activityId,
        registrationId: registration.id,
        questionKey: input.questionKey,
        storageKey: `private/${input.activityId}/${idFromCommand("blob", input.commandId)}`,
        originalName: input.originalName.trim(),
        contentType: input.contentType.trim(),
        byteLength: input.byteLength,
        ownerActorId: actor.actorId,
        status: "uploaded",
        reviewNote: "",
        reviewedBy: null,
        reviewedAt: null,
        revision: 0,
        // The row is a staging placeholder until its bytes are stored; the
        // previous current material stays authoritative if the upload fails.
        current: false,
        contentReady: false,
        createdAt: now,
        updatedAt: now,
      };
      await insertMaterial(trx, material);
      await appendEngineEvent(trx, deps, {
        type: "MaterialUploaded",
        activityId: input.activityId,
        aggregateType: "material",
        aggregateId: material.id,
        revision: material.revision,
        capability: "materials",
        payload: {
          materialId: material.id,
          registrationId: material.registrationId,
          questionKey: material.questionKey,
          storageKey: material.storageKey,
          byteLength: material.byteLength,
        },
      });
      return { body: material, status: 201 };
    },
  );
}

export interface AttachMaterialContentInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly materialId: string;
  /** Fully received temporary file; it is adopted by the storage, not buffered. */
  readonly tempPath: string;
  readonly byteLength: number;
}

async function readHeader(path: string, length = 64): Promise<Uint8Array> {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Stores the actual bytes for a metadata row created by `materials.upload`. */
export async function attachMaterialContent(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: AttachMaterialContentInput,
): Promise<CommandOutcome<StoredMaterial>> {
  const storage = deps.materialStorage;
  if (storage === undefined) {
    throw new DomainError("MATERIAL_CONTENT_UNAVAILABLE", "Material storage is not configured.");
  }
  const actor = runtimeActor(deps);
  if (!Number.isSafeInteger(input.byteLength) || input.byteLength < 0 || input.byteLength > MAX_MATERIAL_UPLOAD_BYTES) {
    throw new DomainError(
      "MATERIAL_NOT_ALLOWED",
      `The uploaded content exceeds the ${MAX_MATERIAL_UPLOAD_BYTES}-byte ceiling.`,
    );
  }
  const header = await readHeader(input.tempPath);
  let writtenKey: string | undefined;
  try {
    return await executeCommand(
      db,
      {
        commandId: input.commandId,
        activityId: input.activityId,
        capability: "materials",
        commandType: "materials.content.attach",
        actor,
        payload: { materialId: input.materialId, byteLength: input.byteLength },
      },
      async (trx) => {
        const activity = await getActivityForUpdate(trx, input.activityId);
        if (activity === null) throw new DomainError("NOT_FOUND", `Activity ${input.activityId} was not found.`);
        requireActive(activity);
        const material = await getMaterialByIdForUpdate(trx, input.materialId);
        if (material === null || material.activityId !== input.activityId) {
          throw new DomainError("NOT_FOUND", "Material was not found.");
        }
        if (material.current && material.contentReady) {
          throw new DomainError("INVALID_TRANSITION", "This material already has stored content.");
        }
        const registration = await getRegistration(trx, material.registrationId);
        if (registration === null || registration.activityId !== input.activityId) {
          throw new DomainError("NOT_FOUND", "Material was not found.");
        }
        const staff = actor.permissions.includes("*") ||
          actor.permissions.includes("materials.manage") ||
          actor.permissions.includes("materials.review");
        if (
          material.ownerActorId !== actor.actorId &&
          !canActFor(actor, registration.participantId, "materials.manage") &&
          !staff
        ) {
          throw new DomainError("FORBIDDEN", "The actor cannot store content for this material.");
        }
        // A late attach for an older staging row must not overwrite a newer
        // upload that already became current (for example a slow 800 MiB PUT
        // finishing after a quick replacement).
        const current = await getCurrentMaterialForUpdate(
          trx,
          material.registrationId,
          material.questionKey,
        );
        if (current !== null && current.id !== material.id) {
          const currentIsNewer = current.uploadSeq !== undefined && material.uploadSeq !== undefined
            ? current.uploadSeq > material.uploadSeq
            : (current.createdAt ?? "") > (material.createdAt ?? "");
          if (currentIsNewer) {
            throw new DomainError("STALE_REVISION", "A newer upload superseded this material.");
          }
        }
        if (input.byteLength !== material.byteLength) {
          throw new DomainError("MATERIAL_NOT_ALLOWED", "The uploaded content does not match the registered size.");
        }
        const { questionnaire, materials } = await releasedMaterialRules(
          trx,
          activity,
          registration.questionnaireHash,
        );
        const slot = fileSlotFor(questionnaire, material.questionKey);
        if (!matchesSlotContent(header, slot)) {
          throw new DomainError(
            "MATERIAL_NOT_ALLOWED",
            "The material content does not match the released purpose.",
          );
        }
        await storage.putFile(material.storageKey, input.tempPath);
        writtenKey = material.storageKey;
        // Bytes are ready; only now does the new row replace the old current
        // one. Both statements share this transaction.
        await retireCurrentMaterial(trx, material.registrationId, material.questionKey);
        const activated = await activateMaterialContent(trx, material, material.revision);
        await updateMaterialCheckStatus(trx, material.registrationId, material.questionKey, "uploaded");
        await appendEngineEvent(trx, deps, {
          type: "MaterialContentStored",
          activityId: input.activityId,
          aggregateType: "material",
          aggregateId: activated.id,
          revision: activated.revision,
          capability: "materials",
          payload: { materialId: activated.id, byteLength: activated.byteLength, storageKey: activated.storageKey },
        });
        return { body: activated, status: 201 };
      },
    );
  } catch (error) {
    if (writtenKey !== undefined) await storage.remove(writtenKey).catch(() => undefined);
    throw error;
  }
}

export async function readMaterialContent(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: {
    readonly activityId: string;
    readonly materialId: string;
    readonly actor: ReturnType<typeof runtimeActor>;
    readonly range?: { readonly start: number; readonly end: number };
  },
): Promise<{
  readonly material: StoredMaterial;
  readonly stream: import("node:stream").Readable;
  readonly size: number;
}> {
  const material = await readMaterialForActor(db, {
    activityId: input.activityId,
    materialId: input.materialId,
    actor: input.actor,
  });
  const storage = deps.materialStorage;
  if (storage === undefined) {
    throw new DomainError("MATERIAL_CONTENT_UNAVAILABLE", "Material storage is not configured.");
  }
  try {
    const { stream, size } = await storage.readStream(material.storageKey, input.range);
    return { material, stream, size };
  } catch {
    throw new DomainError("MATERIAL_CONTENT_UNAVAILABLE", "The material bytes are not available.");
  }
}

export interface ReviewMaterialInput {
  readonly commandId: string;
  readonly activityId: string;
  readonly materialId: string;
  readonly expectedRevision: number;
  readonly status: Extract<StoredMaterial["status"], "approved" | "needs_supplement">;
  readonly note: string;
}

export async function reviewMaterial(
  db: Kysely<Database>,
  deps: RuntimeDeps,
  input: ReviewMaterialInput,
): Promise<CommandOutcome<StoredMaterial>> {
  const actor = runtimeActor(deps);
  requirePermission(actor, "materials.review");
  return executeCommand(
    db,
    {
      commandId: input.commandId,
      activityId: input.activityId,
      capability: "materials",
      commandType: "materials.review",
      actor,
      payload: { materialId: input.materialId, expectedRevision: input.expectedRevision, status: input.status, note: input.note },
    },
    async (trx) => {
      requirePermission(actor, "materials.review");
      const activity = await getActivityForUpdate(trx, input.activityId);
      if (activity === null) throw new DomainError("NOT_FOUND", `Activity ${input.activityId} was not found.`);
      requireActive(activity);
      const material = await getMaterialForUpdate(trx, input.materialId);
      if (material === null) throw new DomainError("NOT_FOUND", `Material ${input.materialId} was not found.`);
      if (material.activityId !== input.activityId) throw new DomainError("CROSS_ACTIVITY", "The material belongs to another activity.");
      if (input.status === "approved" && !material.contentReady) {
        throw new DomainError("MATERIAL_CONTENT_UNAVAILABLE", "Material content must be stored before approval.");
      }
      const next: StoredMaterial = {
        ...material,
        status: input.status,
        reviewNote: input.note.trim(),
        reviewedBy: actor.actorId,
        reviewedAt: deps.now(),
        revision: material.revision + 1,
      };
      const saved = await updateMaterialReview(trx, next, input.expectedRevision);
      await updateMaterialCheckStatus(
        trx,
        saved.registrationId,
        saved.questionKey,
        saved.status,
        saved.reviewNote,
      );
      await appendEngineEvent(trx, deps, {
        type: "MaterialReviewed",
        activityId: input.activityId,
        aggregateType: "material",
        aggregateId: saved.id,
        revision: saved.revision,
        capability: "materials",
        payload: {
          materialId: saved.id,
          registrationId: saved.registrationId,
          questionKey: saved.questionKey,
          status: saved.status,
          note: saved.reviewNote,
          reviewerId: actor.actorId,
        },
      });
      return { body: saved };
    },
  );
}

export async function readMaterialForActor(
  db: Kysely<Database>,
  input: { readonly activityId: string; readonly materialId: string; readonly actor: ReturnType<typeof runtimeActor> },
): Promise<StoredMaterial> {
  const material = await getMaterial(db, input.materialId);
  if (material === null || material.activityId !== input.activityId) {
    throw new DomainError("NOT_FOUND", "Material was not found.");
  }
  const registration = await getRegistration(db, material.registrationId);
  if (registration === null || registration.activityId !== input.activityId) {
    throw new DomainError("NOT_FOUND", "Material was not found.");
  }
  const staffRead = input.actor.permissions.includes("*") ||
    input.actor.permissions.includes("materials.read") ||
    input.actor.permissions.includes("materials.review") ||
    input.actor.permissions.includes("materials.manage");
  if (
    material.ownerActorId !== input.actor.actorId &&
    !canActFor(input.actor, registration.participantId, "materials.manage") &&
    !staffRead
  ) {
    throw new DomainError("NOT_FOUND", "Material was not found.");
  }
  return material;
}

export interface MaterialStagingSweepResult {
  readonly removed: number;
  readonly failed: number;
}

/**
 * Deletes staging metadata and bytes that were never attached. A crash during
 * a PUT leaves one such row; after the retention it is safe to remove.
 */
export async function sweepStaleMaterialStaging(
  db: Kysely<Database>,
  storage: MaterialStorage,
  options: { readonly retentionMs?: number; readonly limit?: number; readonly now?: Date } = {},
): Promise<MaterialStagingSweepResult> {
  const retentionMs = Math.max(options.retentionMs ?? 7 * 24 * 60 * 60_000, 0);
  const dueBefore = new Date((options.now ?? new Date()).getTime() - retentionMs);
  return db.transaction().execute(async (trx) => {
    const rows = await listStaleMaterialStagingForUpdate(
      trx,
      dueBefore,
      Math.min(Math.max(options.limit ?? 100, 1), 500),
    );
    let removed = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await storage.remove(row.storageKey);
        await deleteMaterialRow(trx, row.id);
        removed += 1;
      } catch {
        failed += 1;
      }
    }
    return { removed, failed };
  });
}
