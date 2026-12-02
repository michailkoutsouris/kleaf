// Notification writes: the RPC name and arguments, a fresh client mutation id
// per call, and the notification center's reads they refresh.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
let mutationIds = 0;

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds}`,
    rpcQuery: vi.fn(),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
const invalidated = () => invalidateRpcMock.mock.calls.map(([queries]) => queries as string[]);
const CENTER = ["notifications.list", "notifications.unreadCount"];

describe("notification writes", () => {
  beforeEach(() => {
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({});
    invalidateRpcMock.mockReset();
  });

  it("record, mark read, dismiss, clear and sync attention, each with a fresh client mutation id, refreshing the center", async () => {
    const storage = await import("./notifications-storage");
    const toast = { source: "toast" as const, kind: "success" as const, title: "Invoice issued", actions: [{ label: "Open invoice", to: "/operations/invoices" }] };

    await storage.recordNotification(toast);
    await storage.recordNotification({ source: "update", kind: "info", title: "Update ready", dedupeKey: "update:1.4.0" });
    await storage.markNotificationsRead("n1");
    await storage.markNotificationsRead();
    await storage.dismissNotification("n2");
    await storage.clearNotifications();
    await storage.syncAttentionNotifications();

    expect(calls()).toEqual([
      { name: "notifications.record", args: { ...toast, clientMutationId: "cmid-1" } },
      { name: "notifications.record", args: { source: "update", kind: "info", title: "Update ready", dedupeKey: "update:1.4.0", clientMutationId: "cmid-2" } },
      { name: "notifications.markRead", args: { id: "n1", clientMutationId: "cmid-3" } },
      { name: "notifications.markRead", args: { clientMutationId: "cmid-4" } },
      { name: "notifications.dismiss", args: { id: "n2", clientMutationId: "cmid-5" } },
      { name: "notifications.clear", args: { clientMutationId: "cmid-6" } },
      { name: "notifications.syncAttention", args: { clientMutationId: "cmid-7" } },
    ]);
    expect(invalidated()).toEqual(Array.from({ length: 7 }, () => CENTER));
  });

  it("refreshes nothing when the write fails", async () => {
    const { recordNotification } = await import("./notifications-storage");
    rpcMutationMock.mockRejectedValueOnce(new Error("Locked"));

    await expect(recordNotification({ source: "toast", kind: "error", title: "x" })).rejects.toThrow("Locked");

    expect(invalidated()).toEqual([]);
  });
});
