import {
  env,
  evictDurableObject,
  runInDurableObject,
} from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { SyncHub, type SyncSocketAttachment } from "../src/durable/SyncHub";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    SYNC_HUB: DurableObjectNamespace<SyncHub>;
  }
}

function upgradeRequest(
  scopeType: "organization" | "user",
  scopeId: string,
  identity: { userId?: string; sessionId?: string } = {},
) {
  return new Request("https://sync-hub.internal/connect", {
    headers: {
      Upgrade: "websocket",
      "X-Korvin-Sync-Scope-Type": scopeType,
      "X-Korvin-Sync-Scope-Id": scopeId,
      "X-Korvin-Sync-User-Id": identity.userId ?? "user-1",
      "X-Korvin-Sync-Session-Id": identity.sessionId ?? "session-1",
    },
  });
}

function acceptSocket(response: Response) {
  expect(response.status).toBe(101);
  expect(response.webSocket).toBeDefined();
  const socket = response.webSocket!;
  socket.accept();
  return socket;
}

function nextMessage(socket: WebSocket) {
  return new Promise<string>((resolve) => {
    socket.addEventListener(
      "message",
      (event) => resolve(String(event.data)),
      { once: true },
    );
  });
}

async function expectHint(socket: WebSocket, highWaterCursor: string) {
  expect(JSON.parse(await nextMessage(socket))).toEqual({
    type: "changes_available",
    highWaterCursor,
  });
}

describe("SyncHub Durable Object", () => {
  it("keeps duplicate and out-of-order notifications monotonic", async () => {
    const hub = env.SYNC_HUB.getByName("org:org-1");
    const socket = acceptSocket(
      await hub.fetch(upgradeRequest("organization", "org-1")),
    );
    const firstHint = expectHint(socket, "10");
    await hub.notify("10");
    await firstHint;

    // Register one listener before replaying duplicate/stale cursors. If either
    // is broadcast, it will win the listener and fail the expected "11" hint.
    const nextHint = expectHint(socket, "11");
    await hub.notify("10");
    await hub.notify("7");
    await hub.notify("11");
    await nextHint;
    expect(await hub.getHighWaterCursor()).toBe("11");
    socket.close(1000, "done");
  });

  it("isolates scopes and restores verified socket attachments", async () => {
    const orgHub = env.SYNC_HUB.getByName("org:org-1");
    const otherHub = env.SYNC_HUB.getByName("org:org-2");
    const response = await orgHub.fetch(upgradeRequest("organization", "org-1"));
    expect(response.status).toBe(101);

    await orgHub.notify("12");
    await otherHub.notify("3");
    expect(await orgHub.getHighWaterCursor()).toBe("12");
    expect(await otherHub.getHighWaterCursor()).toBe("3");

    await runInDurableObject(orgHub, async (_instance, state) => {
      const sockets = state.getWebSockets();
      expect(sockets).toHaveLength(1);
      const attachment = sockets[0].deserializeAttachment() as SyncSocketAttachment;
      expect(attachment).toMatchObject({
        scopeType: "organization",
        scopeId: "org-1",
        userId: "user-1",
        sessionId: "session-1",
      });
    });
  });

  it("broadcasts one authoritative hint to two independent sockets", async () => {
    const hub = env.SYNC_HUB.getByName("org:org-broadcast");
    const firstResponse = await hub.fetch(
      upgradeRequest("organization", "org-broadcast", {
        userId: "user-1",
        sessionId: "session-a",
      }),
    );
    const secondResponse = await hub.fetch(
      upgradeRequest("organization", "org-broadcast", {
        userId: "user-2",
        sessionId: "session-b",
      }),
    );
    const first = acceptSocket(firstResponse);
    const second = acceptSocket(secondResponse);
    const firstMessage = expectHint(first, "21");
    const secondMessage = expectHint(second, "21");

    await hub.notify("21");
    await Promise.all([firstMessage, secondMessage]);
    await runInDurableObject(hub, async (_instance, state) => {
      const attachments = state.getWebSockets().map(
        (socket) => socket.deserializeAttachment() as SyncSocketAttachment,
      );
      expect(attachments).toEqual(expect.arrayContaining([
        expect.objectContaining({ userId: "user-1", sessionId: "session-a" }),
        expect.objectContaining({ userId: "user-2", sessionId: "session-b" }),
      ]));
    });
    first.close(1000, "done");
    second.close(1000, "done");
  });

  it("restores hibernated socket attachments and accepts a reconnect", async () => {
    const hub = env.SYNC_HUB.getByName("org:org-hibernation");
    const original = acceptSocket(await hub.fetch(
      upgradeRequest("organization", "org-hibernation", {
        userId: "user-7",
        sessionId: "session-before-eviction",
      }),
    ));
    const initialHint = expectHint(original, "40");
    await hub.notify("40");
    await initialHint;

    // The runtime evicts the instance while hibernating its accepted socket.
    // A subsequent socket message must wake a new instance with its serialized
    // identity attachment still available.
    await evictDurableObject(hub);
    const pong = nextMessage(original);
    original.send("ping");
    expect(await pong).toBe("pong");
    expect(await hub.getHighWaterCursor()).toBe("40");
    await runInDurableObject(hub, async (_instance, state) => {
      const attachments = state.getWebSockets().map(
        (socket) => socket.deserializeAttachment() as SyncSocketAttachment,
      );
      expect(attachments).toContainEqual(expect.objectContaining({
        scopeType: "organization",
        scopeId: "org-hibernation",
        userId: "user-7",
        sessionId: "session-before-eviction",
      }));
    });

    const reconnect = acceptSocket(await hub.fetch(
      upgradeRequest("organization", "org-hibernation", {
        userId: "user-7",
        sessionId: "session-after-reconnect",
      }),
    ));
    const originalHint = expectHint(original, "41");
    const reconnectHint = expectHint(reconnect, "41");
    await hub.notify("41");
    await Promise.all([originalHint, reconnectHint]);

    original.close(1000, "done");
    reconnect.close(1000, "done");
  });

  it("isolates organization and user scope notifications", async () => {
    const orgHub = env.SYNC_HUB.getByName("org:shared-id");
    const userHub = env.SYNC_HUB.getByName("user:shared-id");
    const orgSocket = acceptSocket(
      await orgHub.fetch(upgradeRequest("organization", "shared-id")),
    );
    const userSocket = acceptSocket(
      await userHub.fetch(upgradeRequest("user", "shared-id")),
    );

    const orgFirst = expectHint(orgSocket, "5");
    const userFirst = expectHint(userSocket, "7");
    await orgHub.notify("5");
    await orgFirst;
    await userHub.notify("7");
    await userFirst;

    // Each listener is installed before the opposite scope advances. A leaked
    // notification would resolve it with the wrong cursor before its own hub.
    const orgSecond = expectHint(orgSocket, "6");
    const userSecond = expectHint(userSocket, "8");
    await userHub.notify("8");
    await userSecond;
    await orgHub.notify("6");
    await orgSecond;
    expect(await orgHub.getHighWaterCursor()).toBe("6");
    expect(await userHub.getHighWaterCursor()).toBe("8");

    orgSocket.close(1000, "done");
    userSocket.close(1000, "done");
  });

  it("rejects a verified identity that does not match an initialized hub", async () => {
    const hub = env.SYNC_HUB.getByName("org:org-1");
    expect((await hub.fetch(upgradeRequest("organization", "org-1"))).status).toBe(101);
    expect((await hub.fetch(upgradeRequest("organization", "org-2"))).status).toBe(409);
    expect((await hub.fetch(upgradeRequest("user", "org-1"))).status).toBe(409);
  });
});
