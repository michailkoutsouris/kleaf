import { afterEach, describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";

// The write-through helpers operate on the module-level queryClient singleton.
import {
  queryClient,
  removeRpcListRow,
  removeRpcPageRow,
  upsertRpcListRow,
  upsertRpcPageRow,
} from "./query-client";

const ORG = "org-1";
const listKey = (name: string, args: unknown = {}) =>
  ["rpc", name, ORG, args] as const;

afterEach(() => {
  queryClient.clear();
});

describe("write-through cache priming", () => {
  it("is exercising the app's real queryClient singleton", () => {
    expect(queryClient).toBeInstanceOf(QueryClient);
  });

  it("upserts a new row into a cached list query (prepended)", () => {
    queryClient.setQueryData(listKey("inventory.listInventorySuppliers"), [
      { id: "SUP-1", name: "Alpha" },
    ]);
    upsertRpcListRow("inventory.listInventorySuppliers", {
      id: "SUP-2",
      name: "Beta",
    });
    const rows = queryClient.getQueryData(
      listKey("inventory.listInventorySuppliers"),
    ) as Array<{ id: string; name: string }>;
    expect(rows.map((r) => r.id)).toEqual(["SUP-2", "SUP-1"]);
  });

  it("merges (not duplicates) when upserting an existing id", () => {
    queryClient.setQueryData(listKey("inventory.listInventorySuppliers"), [
      { id: "SUP-1", name: "Alpha", taxId: "111" },
    ]);
    upsertRpcListRow("inventory.listInventorySuppliers", {
      id: "SUP-1",
      name: "Alpha Renamed",
    });
    const rows = queryClient.getQueryData(
      listKey("inventory.listInventorySuppliers"),
    ) as Array<{ id: string; name: string; taxId?: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      id: "SUP-1",
      name: "Alpha Renamed",
      taxId: "111",
    });
  });

  it("removes a raw worker row (internal id + publicId) by its publicId", () => {
    // Raw rows spread the DB row: internal UUID `id` AND `publicId`. Deletes
    // pass the publicId — matching must work on either key.
    queryClient.setQueryData(listKey("customers.listCustomers"), [
      { id: "uuid-aaa", publicId: "CUS-1", fullName: "Maria" },
      { id: "uuid-bbb", publicId: "CUS-2", fullName: "Nikos" },
    ]);
    removeRpcListRow("customers.listCustomers", "CUS-1");
    const rows = queryClient.getQueryData(
      listKey("customers.listCustomers"),
    ) as Array<{ publicId: string }>;
    expect(rows.map((r) => r.publicId)).toEqual(["CUS-2"]);
  });

  it("merges an upsert into a raw worker row matched by publicId overlap", () => {
    queryClient.setQueryData(listKey("customers.listCustomers"), [
      { id: "uuid-aaa", publicId: "CUS-1", fullName: "Maria" },
    ]);
    // The mutation result carries a different internal id snapshot but the
    // same publicId — it must merge, not duplicate.
    upsertRpcListRow("customers.listCustomers", {
      publicId: "CUS-1",
      fullName: "Maria Renamed",
    });
    const rows = queryClient.getQueryData(
      listKey("customers.listCustomers"),
    ) as Array<{ publicId: string; fullName: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].fullName).toBe("Maria Renamed");
  });

  it("matches rows by publicId when there is no id field", () => {
    queryClient.setQueryData(listKey("x.list"), [
      { publicId: "P-1", v: 1 },
    ]);
    upsertRpcListRow("x.list", { publicId: "P-1", v: 2 });
    const rows = queryClient.getQueryData(listKey("x.list")) as Array<{
      publicId: string;
      v: number;
    }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].v).toBe(2);
  });

  it("removes a row from a cached list query", () => {
    queryClient.setQueryData(listKey("x.list"), [
      { id: "A" },
      { id: "B" },
    ]);
    removeRpcListRow("x.list", "A");
    const rows = queryClient.getQueryData(listKey("x.list")) as Array<{
      id: string;
    }>;
    expect(rows.map((r) => r.id)).toEqual(["B"]);
  });

  it("upserts into an array FIELD of a cached pageData object", () => {
    queryClient.setQueryData(listKey("pageData.getExpensesPageData"), {
      suppliers: [{ id: "SUP-1", name: "Alpha" }],
      bills: [],
      metrics: { supplierCount: 1 },
    });
    upsertRpcPageRow("pageData.getExpensesPageData", "suppliers", {
      id: "SUP-2",
      name: "Beta",
    });
    const page = queryClient.getQueryData(
      listKey("pageData.getExpensesPageData"),
    ) as { suppliers: Array<{ id: string }>; metrics: unknown };
    expect(page.suppliers.map((s) => s.id)).toEqual(["SUP-2", "SUP-1"]);
    // Other fields (server-computed metrics) are left untouched for the refetch.
    expect(page.metrics).toEqual({ supplierCount: 1 });
  });

  it("removes from an array FIELD of a cached pageData object", () => {
    queryClient.setQueryData(listKey("pageData.getExpensesPageData"), {
      suppliers: [{ id: "SUP-1" }, { id: "SUP-2" }],
    });
    removeRpcPageRow("pageData.getExpensesPageData", "suppliers", "SUP-1");
    const page = queryClient.getQueryData(
      listKey("pageData.getExpensesPageData"),
    ) as { suppliers: Array<{ id: string }> };
    expect(page.suppliers.map((s) => s.id)).toEqual(["SUP-2"]);
  });

  it("primes every arg-variant of the same query (setQueriesData by prefix)", () => {
    queryClient.setQueryData(listKey("pageData.getExpensesPageData", {}), {
      suppliers: [],
    });
    queryClient.setQueryData(
      listKey("pageData.getExpensesPageData", { includeInventoryItems: false }),
      { suppliers: [] },
    );
    upsertRpcPageRow("pageData.getExpensesPageData", "suppliers", { id: "SUP-9" });
    const a = queryClient.getQueryData(
      listKey("pageData.getExpensesPageData", {}),
    ) as { suppliers: Array<{ id: string }> };
    const b = queryClient.getQueryData(
      listKey("pageData.getExpensesPageData", { includeInventoryItems: false }),
    ) as { suppliers: Array<{ id: string }> };
    expect(a.suppliers).toHaveLength(1);
    expect(b.suppliers).toHaveLength(1);
  });

  it("no-ops safely when the query isn't cached or the field is absent", () => {
    expect(() =>
      upsertRpcPageRow("pageData.notCached", "suppliers", { id: "X" }),
    ).not.toThrow();
    queryClient.setQueryData(listKey("pageData.getExpensesPageData"), {
      bills: [],
    });
    upsertRpcPageRow("pageData.getExpensesPageData", "suppliers", { id: "X" });
    const page = queryClient.getQueryData(
      listKey("pageData.getExpensesPageData"),
    ) as Record<string, unknown>;
    expect(page.suppliers).toBeUndefined();
  });
});
