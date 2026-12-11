import { describe, expect, it, vi } from "vitest";

import { rpcQueryKey } from "@/lib/query-client";
import type { RpcName } from "@/shared/rpc-catalogue";

const NAMES: RpcName[] = ["notifications.list", "notifications.unreadCount", "agentGrants.listGrants", "customers.listCustomers"];

describe("a change announced by the local service", () => {
  it("refreshes every read for records, only the notification center for a notification, only the grants for an agent", async () => {
    vi.resetModules();
    let announce: (change?: { kind: string; changeSource: string }) => void = () => {};
    vi.stubGlobal("kleafDesktop", { onChanged: (callback: typeof announce) => ((announce = callback), () => {}), setLanguage: () => {} });
    const { queryClient: client } = await import("@/lib/query-client");
    const keys = NAMES.map((name) => rpcQueryKey(name, { q: "any" }));
    const invalidated = () => keys.map((key) => client.getQueryState(key)?.isInvalidated);
    const reset = () => keys.forEach((key) => client.setQueryData(key, ["cached"]));

    reset();
    announce({ kind: "notifications", changeSource: "desktop" });
    expect(invalidated()).toEqual([true, true, false, false]);

    reset();
    announce({ kind: "agents", changeSource: "mcp:Claude" });
    expect(invalidated()).toEqual([false, false, true, false]);

    reset();
    announce({ kind: "records", changeSource: "desktop" });
    expect(invalidated()).toEqual([true, true, true, true]);
    client.clear();
    vi.unstubAllGlobals();
  });
});
