import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const idb = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idb.values.get(key)),
  set: vi.fn(async (key: string, value: string) => {
    idb.values.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idb.values.delete(key);
  }),
}));

import {
  configureQueryCacheScope,
  getTabSyncCursor,
  invalidateOrganizationScope,
  queryPersistOptions,
  setTabSyncCursor,
} from "@/lib/query-client";

const orgKey = (organizationId: string, rpcName: string, args: object = {}) =>
  ["rpc", "org", organizationId, rpcName, args] as const;

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

beforeEach(() => {
  idb.values.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

  it("keeps persisted snapshots partitioned by authenticated user and organization", async () => {
    vi.useFakeTimers();
    const persister = queryPersistOptions.persister;
    const first = {
      timestamp: 1,
      buster: "test",
      clientState: { mutations: [], queries: [] },
    };
    const second = { ...first, timestamp: 2 };

    configureQueryCacheScope({ userId: "user-1", organizationId: "org-1" });
    const firstWrite = Promise.resolve(persister.persistClient(first));
    await vi.advanceTimersByTimeAsync(1_000);
    await firstWrite;

    configureQueryCacheScope({ userId: "user-1", organizationId: "org-2" });
    expect(await persister.restoreClient()).toBeUndefined();
    const secondWrite = Promise.resolve(persister.persistClient(second));
    await vi.advanceTimersByTimeAsync(1_000);
    await secondWrite;

    configureQueryCacheScope({ userId: "user-1", organizationId: "org-1" });
    expect(await persister.restoreClient()).toEqual(first);
    configureQueryCacheScope({ userId: "user-1", organizationId: "org-2" });
    expect(await persister.restoreClient()).toEqual(second);
    expect([...idb.values.keys()]).toHaveLength(2);
  });

  it("does not let one tab advance another tab's cursor", () => {
    const firstTab = storage();
    const secondTab = storage();

    vi.stubGlobal("sessionStorage", firstTab);
    setTabSyncCursor("organization", "org-1", "7");
    expect(getTabSyncCursor("organization", "org-1")).toBe("7");

    vi.stubGlobal("sessionStorage", secondTab);
    expect(getTabSyncCursor("organization", "org-1")).toBe("0");
    setTabSyncCursor("organization", "org-1", "11");

    vi.stubGlobal("sessionStorage", firstTab);
    expect(getTabSyncCursor("organization", "org-1")).toBe("7");
    vi.stubGlobal("sessionStorage", secondTab);
    expect(getTabSyncCursor("organization", "org-1")).toBe("11");
  });
});
