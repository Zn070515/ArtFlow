import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ publicCode: "SPRING-1" }),
  Link: ({ to, params, children }: {
    readonly to: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly children: ReactNode;
  }) => <a href={to.replace(/\$publicCode/g, params?.publicCode ?? "")}>{children}</a>,
}));
vi.mock("../api/public-results.js", () => ({
  fetchPublicProgram: vi.fn(async () => ({
    activity: { publicCode: "SPRING-1", title: "春季十佳" },
    entries: [{
      order: 1,
      participantId: "p1",
      name: "开场舞",
      song: "合唱",
      note: "提前候场",
      startsAt: null,
    }],
  })),
  PublicProgramNotFound: class PublicProgramNotFound extends Error {},
}));

import { ProgramPage } from "./program.js";

describe("ProgramPage", () => {
  it("renders the official program timeline and print action", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ProgramPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("heading", { name: "春季十佳" })).toBeInTheDocument();
    expect(screen.getByText("正式节目单")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "节目单" })).toBeInTheDocument();
    expect(screen.getByText("开场舞")).toBeInTheDocument();
    expect(screen.getByText(/1 · 合唱/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打印" })).toBeInTheDocument();
  });
});
