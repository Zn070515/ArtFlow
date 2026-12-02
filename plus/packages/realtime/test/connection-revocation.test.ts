import type { WebSocket } from "ws";
import { describe, expect, it } from "vitest";

import type { RealtimeActor, RealtimeTopic } from "../src/protocol/topic.js";
import { CLOSE_CODES, PROTOCOL_VERSION } from "../src/protocol/version.js";
import { RealtimeConnection } from "../src/server/connection.js";
import { RealtimeHub } from "../src/server/hub.js";
import type { RealtimeLogger } from "../src/server/hub.js";

const logger: RealtimeLogger = { error: () => undefined, info: () => undefined };

class FakeSocket {
  readyState = 1;
  bufferedAmount = 0;
  readonly messages: { readonly type: string; readonly [key: string]: unknown }[] = [];
  closed: { readonly code?: number; readonly reason?: string } | null = null;
  private readonly handlers = new Map<string, (value: unknown) => void>();

  send(raw: string): void {
    this.messages.push(JSON.parse(raw) as { readonly type: string });
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
    this.readyState = 3;
  }

  ping(): void {}

  terminate(): void {
    this.readyState = 3;
  }

  on(event: string, handler: (value: unknown) => void): void {
    this.handlers.set(event, handler);
  }

  emit(event: string, value: unknown): void {
    this.handlers.get(event)?.(value);
  }
}

function votingTopic(counter: { seq: number }): RealtimeTopic {
  return {
    namespace: "voting",
    parse: () => ({ activityId: "act", aggregateId: "act" }),
    authorize: async (actor: RealtimeActor) => actor.permissions.includes("voting.manage"),
    snapshot: async () => ({ seq: counter.seq++, data: { seq: counter.seq } }),
  };
}

async function subscribed(socket: FakeSocket): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (socket.messages.some((message) => message.type === "subscribed")) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("subscription did not complete");
}

describe("realtime revocation", () => {
  it("drops a subscription when the permission is removed", async () => {
    const socket = new FakeSocket();
    const counter = { seq: 1 };
    const hub = new RealtimeHub({ pollIntervalMs: 60_000, logger });
    let actor: RealtimeActor = {
      actorId: "actor-1",
      roles: [],
      permissions: ["voting.manage"],
    };
    const connection = new RealtimeConnection(
      socket as unknown as WebSocket,
      actor,
      new Map([["voting", votingTopic(counter)]]),
      hub,
      logger,
      "peer-1",
      1_000,
      async () => actor,
    );
    connection.start();
    socket.emit("message", JSON.stringify({
      v: PROTOCOL_VERSION,
      type: "subscribe",
      id: "sub-1",
      topic: "voting:act",
    }));
    await subscribed(socket);

    actor = { actorId: "actor-1", roles: [], permissions: [] };
    socket.messages.length = 0;
    await connection.refreshActor();
    await hub.tick();

    expect(socket.messages.some((message) => message.type === "snapshot")).toBe(false);
    expect(socket.messages.some((message) =>
      message.type === "error" && message.code === "FORBIDDEN")).toBe(true);
    connection.close(1000, "done");
    await hub.stop();
  });

  it("closes the socket, without rejecting, when revalidation hits a database fault", async () => {
    const socket = new FakeSocket();
    const hub = new RealtimeHub({ pollIntervalMs: 60_000, logger });
    const connection = new RealtimeConnection(
      socket as unknown as WebSocket,
      { actorId: "actor-1", roles: [], permissions: ["voting.manage"] },
      new Map([["voting", votingTopic({ seq: 1 })]]),
      hub,
      logger,
      "peer-3",
      1_000,
      async () => {
        throw new Error("database unavailable");
      },
    );
    connection.start();

    await expect(connection.refreshActor()).resolves.toBe(false);

    expect(socket.closed?.code).toBe(CLOSE_CODES.internal);
    await hub.stop();
  });

  it("closes the socket when the original session is revoked", async () => {
    const socket = new FakeSocket();
    const hub = new RealtimeHub({ pollIntervalMs: 60_000, logger });
    const connection = new RealtimeConnection(
      socket as unknown as WebSocket,
      { actorId: "actor-1", roles: [], permissions: ["voting.manage"] },
      new Map([["voting", votingTopic({ seq: 1 })]]),
      hub,
      logger,
      "peer-2",
      1_000,
      async () => null,
    );
    connection.start();

    await connection.refreshActor();

    expect(socket.closed?.code).toBe(CLOSE_CODES.unauthenticated);
    await hub.stop();
  });
});
