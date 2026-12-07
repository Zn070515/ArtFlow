import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const submitRegistrationMock = vi.hoisted(() => vi.fn());
const saveAnswerMock = vi.hoisted(() => vi.fn());
const uploadMetadataMock = vi.hoisted(() => vi.fn());
const startResumableUploadMock = vi.hoisted(() => vi.fn());

vi.mock("../../api/registrations.js", () => ({
  saveAnswer: saveAnswerMock,
  submitRegistration: submitRegistrationMock,
  uploadMaterialContent: vi.fn(),
  uploadMaterialMetadata: uploadMetadataMock,
}));
vi.mock("../../api/resumableUpload.js", () => ({
  startResumableUpload: startResumableUploadMock,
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

  it("pauses, resumes and cancels a resumable upload", async () => {
    uploadMetadataMock.mockResolvedValue({ id: "material-1" });
    let resolveDone: () => void = () => undefined;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const job = {
      done,
      resumed: false,
      resumable: true,
      cancelled: false,
      pause: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(async () => {
        job.cancelled = true;
        resolveDone();
      }),
      preserve: vi.fn(),
    };
    startResumableUploadMock.mockResolvedValue(job);
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    const file = new File(["ID3-demo"], "demo.mp3", { type: "audio/mpeg" });
    fireEvent.change(screen.getByLabelText("音频"), { target: { files: [file] } });

    fireEvent.click(await screen.findByRole("button", { name: "暂停" }));
    expect(job.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByText("已暂停 · 0%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "继续" }));
    expect(job.resume).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(await screen.findByText("已取消上传")).toBeInTheDocument();
    expect(job.cancel).toHaveBeenCalledTimes(1);
  });

  it("summarises every missing field, focuses the summary and links to each field", async () => {
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "提交报名" }));

    const summary = await screen.findByRole("alert", { name: "表单错误摘要" });
    expect(summary).toHaveTextContent("请检查以下问题");
    expect(summary).toHaveTextContent("请填写「姓名」");
    expect(summary).toHaveTextContent("请填写「曲目」");
    expect(summary).toHaveTextContent("请上传「音频」");
    expect(screen.queryByText(/Required question/)).toBeNull();
    await waitFor(() => expect(summary).toHaveFocus());
    expect(submitRegistrationMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("link", { name: "请填写「姓名」" }));
    expect(document.getElementById("question-name")).toHaveFocus();
  });

  it("clears a field error once the answer is filled", async () => {
    render(<RegistrationForm detail={detail} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "提交报名" }));
    await screen.findByRole("alert", { name: "表单错误摘要" });

    fireEvent.change(screen.getByLabelText(/姓名/), { target: { value: "Alice" } });

    expect(screen.queryByRole("link", { name: "请填写「姓名」" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "请填写「曲目」" })).toBeInTheDocument();
  });
});
