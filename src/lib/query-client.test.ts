import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { invalidateOrganizationScope } from "@/lib/query-client";

const orgKey = (organizationId: string, rpcName: string, args: object = {}) =>
  ["rpc", "org", organizationId, rpcName, args] as const;

describe("scope-first query coordination", () => {
  it("cancels before invalidating every argument variant in only the old organization", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    const first = orgKey("org-1", "customers.listCustomers", { q: "first" });
    const second = orgKey("org-1", "customers.listCustomers", { q: "second" });
    const isolated = orgKey("org-2", "customers.listCustomers");
    client.setQueryData(first, ["first"]);
    client.setQueryData(second, ["second"]);
    client.setQueryData(isolated, ["isolated"]);

    const calls: string[] = [];
    const cancel = vi.spyOn(client, "cancelQueries").mockImplementation(async (filters) => {
      calls.push("cancel");
      expect(filters.queryKey).toEqual(["rpc", "org", "org-1"]);
    });
    const originalInvalidate = client.invalidateQueries.bind(client);
    const invalidate = vi.spyOn(client, "invalidateQueries").mockImplementation(async (filters, options) => {
      calls.push("invalidate");
      return originalInvalidate(filters, options);
    });

    await invalidateOrganizationScope(client, "org-1");

    expect(calls).toEqual(["cancel", "invalidate"]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["rpc", "org", "org-1"], refetchType: "active" },
    );
    expect(client.getQueryState(first)?.isInvalidated).toBe(true);
    expect(client.getQueryState(second)?.isInvalidated).toBe(true);
    expect(client.getQueryState(isolated)?.isInvalidated).toBe(false);
  });
});
