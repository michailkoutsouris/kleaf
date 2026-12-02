import { describe, expect, it, vi } from "vitest";

import { invalidateRpc, queryClient } from "@/lib/query-client";
import { rpcQueryKey } from "@/lib/rpc-hooks";

describe("refreshing after a write", () => {
  it("invalidates every argument variant of the named RPC, and nothing else", () => {
    const first = rpcQueryKey("customers.listCustomers", { q: "first" });
    const second = rpcQueryKey("customers.listCustomers", { q: "second" });
    const other = rpcQueryKey("suppliers.listSuppliers");
    for (const key of [first, second, other]) queryClient.setQueryData(key, ["cached"]);

    invalidateRpc(["customers.listCustomers"]);

    expect(queryClient.getQueryState(first)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(second)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false);
    queryClient.clear();
  });
});

describe("a change announced by the local service", () => {
  it("refreshes every query, except that a notification write refreshes only the notification center", async () => {
    vi.resetModules();
    let announce: (change?: { rpc: string; changeSource: string }) => void = () => {};
    vi.stubGlobal("korvinDesktop", { onChanged: (callback: typeof announce) => ((announce = callback), () => {}) });
    const { queryClient: client } = await import("@/lib/query-client");
    const keys = ["notifications.list", "notifications.unreadCount", "customers.listCustomers"].map((name) => rpcQueryKey(name));
    const invalidated = () => keys.map((key) => client.getQueryState(key)?.isInvalidated);
    const reset = () => keys.forEach((key) => client.setQueryData(key, ["cached"]));

    reset();
    announce({ rpc: "notifications.record", changeSource: "desktop" });
    expect(invalidated()).toEqual([true, true, false]);

    reset();
    announce({ rpc: "customers.upsertCustomer", changeSource: "desktop" });
    expect(invalidated()).toEqual([true, true, true]);
    client.clear();
    vi.unstubAllGlobals();
  });
});
