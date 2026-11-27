import { describe, expect, it } from "vitest";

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
