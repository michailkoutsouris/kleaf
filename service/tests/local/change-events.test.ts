// The local service tells every surface when records changed, so each open
// window can refresh what it shows (this replaces the hosted realtime hub).
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { localRpcHandlers } from "../../src/routes/registry";
import type { LocalRpcCtx } from "../../src/routes/types";
import { freshBusinessFile } from "./helpers";

const saveCustomer = (fullName: string) => ({ fullName, country: "GR", clientMutationId: crypto.randomUUID() });

describe("change events", () => {
  it("announces a committed change once, after the commit, with its kind and change source", async () => {
    const { service } = await freshBusinessFile();
    const seen: Array<{ change: unknown; customers: unknown }> = [];
    service.onChange((change) => {
      // Runs after the commit: a read made from the listener already sees the change.
      seen.push({ change, customers: service.dispatch("customers.listCustomers", {}, "desktop") });
    });

    await service.dispatch("customers.upsertCustomer", saveCustomer("Announced Customer"), "mcp:Test agent");

    expect(seen).toHaveLength(1);
    // It carries the History entries the call wrote, so a notice needs no second read of History.
    expect(seen[0].change).toEqual({
      kind: "records",
      changeSource: "mcp:Test agent",
      changes: [{ id: expect.any(String), action: "create", entityType: "customer", entityLabel: "Announced Customer" }],
    });
    expect(await seen[0].customers).toEqual([expect.objectContaining({ fullName: "Announced Customer" })]);
  });

  it("announces nothing for a read or for a mutation that changed nothing", async () => {
    const { service } = await freshBusinessFile();
    const seen: unknown[] = [];
    service.onChange((change) => seen.push(change));

    await service.dispatch("customers.listCustomers", {}, "desktop");
    await expect(
      service.dispatch("customers.upsertCustomer", { fullName: 42, country: "GR", clientMutationId: "c1" }, "desktop"),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    expect(seen).toEqual([]);
  });

  it("announces only the History of transactions that committed when a call fails part way", async () => {
    const { service } = await freshBusinessFile();
    const upsert = localRpcHandlers["customers.upsertCustomer"];
    // A write that commits one transaction, then writes again and fails inside the second, after its History entry.
    const spy = vi.spyOn(localRpcHandlers, "customers.upsertCustomer").mockImplementation(async (ctx: LocalRpcCtx) => {
      await upsert(ctx);
      const failing = {
        ...ctx.pool,
        transaction: (work: Parameters<LocalRpcCtx["pool"]["transaction"]>[0]) =>
          ctx.pool.transaction(async (tx) => {
            await work(tx);
            throw new Error("fails after its History entry");
          }),
      };
      await upsert({ ...ctx, pool: failing, args: saveCustomer("Rolled Back") });
      return null as never;
    });
    onTestFinished(() => spy.mockRestore());
    const seen: unknown[] = [];
    service.onChange((change) => seen.push(change));

    await expect(service.dispatch("customers.upsertCustomer", saveCustomer("Committed"), "desktop")).rejects.toThrow();

    expect(seen).toEqual([
      {
        kind: "records",
        changeSource: "desktop",
        changes: [{ id: expect.any(String), action: "create", entityType: "customer", entityLabel: "Committed" }],
      },
    ]);
    const customers = (await service.dispatch("customers.listCustomers", {}, "desktop")) as Array<{ fullName: string }>;
    expect(customers.map((c) => c.fullName)).toEqual(["Committed"]);
  });

  it("stops announcing to a listener that unsubscribed", async () => {
    const { service } = await freshBusinessFile();
    const seen: unknown[] = [];
    const unsubscribe = service.onChange((change) => seen.push(change));

    await service.dispatch("customers.upsertCustomer", saveCustomer("First"), "desktop");
    unsubscribe();
    await service.dispatch("customers.upsertCustomer", saveCustomer("Second"), "desktop");

    expect(seen).toHaveLength(1);
  });
});
