import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const submitRegistrationMock = vi.hoisted(() => vi.fn());
const saveAnswerMock = vi.hoisted(() => vi.fn());

vi.mock("../../api/registrations.js", () => ({
  saveAnswer: saveAnswerMock,
  submitRegistration: submitRegistrationMock,
  uploadMaterialContent: vi.fn(),
  uploadMaterialMetadata: vi.fn(),
}));

import type { RegistrationDetail } from "../../api/registrations.js";
import { RegistrationForm } from "./RegistrationForm.js";

const detail: RegistrationDetail = {
  activity: { id: "activity-1", title: "春季现场", status: "active", publicCode: "SPRING-1" },
  registration: {
    id: "registration-1",
    activityId: "activity-1",
    participantId: "participant-1",
    questionnaireVersion: "v1",
    questionnaireHash: "hash-1",
    status: "draft",
    answers: {},
    revision: 1,
    reviewNote: "",
  },
  questionnaire: {
    version: "v1",
    questions: [
      { key: "name", label: "姓名", type: "text", required: true },
      { key: "song", label: "曲目", type: "text", required: true },
      { key: "notice", label: "说明", type: "notice", required: false },
      {
        key: "audio",
        label: "音频",
        type: "file",
        required: true,
        file: { slot: "audio", purpose: "演唱音频", accepts: ["audio/mpeg"] },
      },
    ],
    fileSlots: [],
  },
  materials: [],
};

afterEach(() => {
  vi.useRealTimers();
});

describe("RegistrationForm", () => {
  it("uses a Console form workspace with full-row file slots", () => {
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "春季现场" })).toHaveClass("ui-page-title");
    expect(screen.getByRole("heading", { name: "春季现场" })).not.toHaveClass("results-title");
    expect(document.querySelector(".registration-question-grid")).not.toBeNull();
    expect(document.querySelector(".question-file")).toHaveClass("question-full-row");
    expect(document.querySelector(".question-notice")).toHaveClass("question-full-row");
    expect(document.querySelector(".registration-actions")).not.toBeNull();
    expect(screen.getByRole("button", { name: "保存草稿" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交报名" })).toBeInTheDocument();
    expect(document.querySelector(".review-note")).toBeNull();
  });

  it("announces save feedback to assistive technology", async () => {
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));

    expect(await screen.findByText("草稿已保存")).toHaveAttribute("aria-live", "polite");
  });

  it("autosaves a text answer after the typing pause", async () => {
    vi.useFakeTimers();
    saveAnswerMock.mockResolvedValue({ revision: 2 });
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/姓名/), {
      target: { value: "Alice" },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(saveAnswerMock).toHaveBeenCalledWith(
      "activity-1",
      "registration-1",
      expect.any(String),
      1,
      "name",
      "Alice",
    );
  });

  it("names the missing field in Chinese instead of exposing its schema key", async () => {
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "提交报名" }));

    expect(await screen.findByText("请填写「姓名」")).toBeInTheDocument();
    expect(screen.queryByText(/Required question/)).toBeNull();
    expect(document.activeElement).toHaveAttribute("id", "question-name");
    expect(submitRegistrationMock).not.toHaveBeenCalled();
  });
});
