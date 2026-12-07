import type { QuestionnaireFileSlot } from "@artflow-plus/domain";
import { describe, expect, it } from "vitest";

import { matchesSlotContent } from "../src/material-service.js";

function slot(purpose: string, accepts: readonly string[]): QuestionnaireFileSlot {
  return { slot: "test", purpose, accepts };
}

function bytes(...values: readonly number[]): Uint8Array {
  return Uint8Array.from(values);
}

function at(offset: number, text: string): Uint8Array {
  const result = new Uint8Array(offset + text.length);
  result.set([...text].map((character) => character.charCodeAt(0)), offset);
  return result;
}

const MP3_ID3 = at(0, "ID3");
const WAV = at(0, "RIFF....WAVE");
const MP4 = at(4, "ftypisom");
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a);
const PDF = at(0, "%PDF-1.7");
const DOCX_ZIP = bytes(0x50, 0x4b, 0x03, 0x04);
const DOC_OLE = bytes(0xd0, 0xcf, 0x11, 0xe0);

describe("material content rules", () => {
  it("accepts audio signatures for an audio extension slot", () => {
    const audio = slot("accompaniment", [".mp3", ".wav"]);
    expect(matchesSlotContent(MP3_ID3, audio)).toBe(true);
    expect(matchesSlotContent(WAV, audio)).toBe(true);
    expect(matchesSlotContent(PNG, audio)).toBe(false);
  });

  it("accepts every category a mixed slot advertises", () => {
    const mixed = slot("video", [".mp4", ".jpg", ".png"]);
    expect(matchesSlotContent(MP4, mixed)).toBe(true);
    expect(matchesSlotContent(JPEG, mixed)).toBe(true);
    expect(matchesSlotContent(PNG, mixed)).toBe(true);
    expect(matchesSlotContent(PDF, mixed)).toBe(false);
  });

  it("uses standard extensions when the purpose is unknown", () => {
    const portfolio = slot("portfolio", [".pdf", ".docx"]);
    expect(matchesSlotContent(PDF, portfolio)).toBe(true);
    expect(matchesSlotContent(DOCX_ZIP, portfolio)).toBe(true);
    expect(matchesSlotContent(DOC_OLE, portfolio)).toBe(true);
    expect(matchesSlotContent(JPEG, portfolio)).toBe(false);
  });

  it("falls back to a known purpose when every extension is unknown", () => {
    expect(matchesSlotContent(MP3_ID3, slot("audio", [".dat"]))).toBe(true);
    expect(matchesSlotContent(PNG, slot("audio", [".dat"]))).toBe(false);
  });

  it("fails closed when neither the purpose nor the extensions are known", () => {
    expect(matchesSlotContent(MP3_ID3, slot("portfolio", [".dat"]))).toBe(false);
    expect(matchesSlotContent(PDF, slot("portfolio", []))).toBe(false);
  });

  it("rejects content that only matches a different category", () => {
    expect(matchesSlotContent(MP4, slot("photo", [".jpg"]))).toBe(false);
    expect(matchesSlotContent(DOCX_ZIP, slot("audio", [".mp3"]))).toBe(false);
  });
});
