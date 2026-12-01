import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchVotingSessionsMock = vi.hoisted(() => vi.fn());
const fetchExecutionsMock = vi.hoisted(() => vi.fn());
const fetchPublishingStateMock = vi.hoisted(() => vi.fn());

vi.mock("../../api/voting.js", () => ({
  fetchVotingSessions: fetchVotingSessionsMock,
  fetchExecutions: fetchExecutionsMock,
  fetchPublishingState: fetchPublishingStateMock,
  startExecution: vi.fn(),
  closeExecution: vi.fn(),
  openVoteSession: vi.fn(),
  closeVoteSession: vi.fn(),
  previewVoteResult: vi.fn(),
  confirmVoteResult: vi.fn(),
  releaseVoteResult: vi.fn(),
}));

vi.mock("../../realtime/useRealtimeTopic.js", () => ({
  useRealtimeTopic: () => ({ fallback: false }),
}));

import { VotingCard } from "./VotingCard.js";

function renderCard(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VotingCard
        activityId="act-1"
        canManageVotes
        canManageResults
        canManageSessions
      />
    </QueryClientProvider>,
  );
}

describe("VotingCard", () => {
  beforeEach(() => {
    fetchVotingSessionsMock.mockReset();
    fetchVotingSessionsMock.mockResolvedValue({ activityId: "act-1", sessions: [] });
    fetchExecutionsMock.mockReset();
    fetchExecutionsMock.mockResolvedValue([]);
    fetchPublishingStateMock.mockReset();
    fetchPublishingStateMock.mockResolvedValue({ stages: [] });
  });

  it("keeps voting and publishing start modes independent", async () => {
    renderCard();
    expect(await screen.findByText("投票与发布")).toBeInTheDocument();

    const selects = await screen.findAllByLabelText("启动模式");
    expect(selects).toHaveLength(2);
    expect(selects[0]).toHaveValue("rehearsal");
    expect(selects[1]).toHaveValue("rehearsal");

    fireEvent.change(selects[0]!, { target: { value: "formal" } });
    expect(selects[0]).toHaveValue("formal");
    expect(selects[1]).toHaveValue("rehearsal");

    fireEvent.change(selects[1]!, { target: { value: "formal" } });
    expect(selects[0]).toHaveValue("formal");
  });

  it("uses Chinese copy for the missing vote session", async () => {
    renderCard();
    expect(await screen.findByText("先启动投票会话。")).toBeInTheDocument();
    expect(screen.queryByText(/先启动 voting/)).toBeNull();
  });
});
