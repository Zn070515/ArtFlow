import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FileMetadataField } from "./FileMetadataField.js";

describe("FileMetadataField", () => {
  it("shows registered metadata and a stored-bytes confirmation", () => {
    render(
      <FileMetadataField
        question={{
          key: "audio",
          label: "音频材料",
          type: "file",
          required: true,
          file: { slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 1024 },
        }}
        material={{
          id: "material-1",
          questionKey: "audio",
          originalName: "demo.mp3",
          contentType: "audio/mpeg",
          byteLength: 2048,
          status: "uploaded",
          contentReady: true,
          revision: 0,
        }}
        disabled={false}
        busy={false}
        uploadState={null}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
        onFile={vi.fn()}
      />,
    );
    expect(screen.getByText(/demo\.mp3/)).toBeInTheDocument();
    expect(screen.getByText("重新选择文件")).toBeInTheDocument();
    expect(screen.getByText(/已上传/)).toBeInTheDocument();
    expect(screen.queryByText(/字节已保存/)).not.toBeInTheDocument();
  });

  it("shows upload progress while the bytes are being sent", () => {
    render(
      <FileMetadataField
        question={{
          key: "audio",
          label: "音频材料",
          type: "file",
          required: true,
          file: { slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 1024 },
        }}
        material={undefined}
        disabled={false}
        busy
        progress={42}
        uploadState={{ paused: false, resumed: false, resumable: true }}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
        onFile={vi.fn()}
      />,
    );

    expect(screen.getByText("正在上传… 42%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "音频材料上传进度" })).toHaveAttribute("value", "42");
    expect(screen.getByRole("button", { name: "暂停" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "取消" })).toBeInTheDocument();
  });

  it("shows a field error and marks the input invalid", () => {
    render(
      <FileMetadataField
        question={{
          key: "audio",
          label: "音频材料",
          type: "file",
          required: true,
          file: { slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 1024 },
        }}
        material={undefined}
        disabled={false}
        busy={false}
        error="请上传「音频材料」"
        uploadState={null}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
        onFile={vi.fn()}
      />,
    );

    const input = screen.getByLabelText("音频材料");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "question-audio-error");
    expect(screen.getByText("请上传「音频材料」")).toHaveClass("ui-field__error");
  });

  it("shows a paused upload and offers resume", () => {
    render(
      <FileMetadataField
        question={{
          key: "audio",
          label: "音频材料",
          type: "file",
          required: true,
          file: { slot: "audio", purpose: "audio", accepts: [".mp3"], maxBytes: 1024 },
        }}
        material={undefined}
        disabled={false}
        busy
        progress={42}
        uploadState={{ paused: true, resumed: true, resumable: true }}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
        onFile={vi.fn()}
      />,
    );

    expect(screen.getByText("已暂停 · 42%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "继续" })).toBeInTheDocument();
  });
});
