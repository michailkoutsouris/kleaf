import { describe, expect, it } from "vitest";

import { localRpcHandlers } from "../../src/routes/registry";
import { freshBusinessFile, inspect } from "./helpers";

describe("dispatch", () => {
  it("files every handler under the RPC name it was declared for", () => {
    const misfiled = Object.entries(localRpcHandlers as Record<string, { rpcName?: string }>)
      .filter(([name, handler]) => handler.rpcName !== name)
      .map(([name, handler]) => `${name} -> ${handler.rpcName}`);
    expect(misfiled).toEqual([]);
  });

  it("refuses an RPC name missing from the registry", async () => {
    const { service } = await freshBusinessFile();
    await expect(service.dispatch("customers.dropEverything", {}, "desktop")).rejects.toMatchObject({
      status: 404,
      code: "RPC_NOT_FOUND",
    });
  });

  it("refuses arguments that fail the handler's zod schema before the handler runs", async () => {
    const { service, path } = await freshBusinessFile();
    await expect(
      service.dispatch("customers.upsertCustomer", { fullName: 42, country: "GR", clientMutationId: "c1" }, "desktop"),
    ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR", message: expect.stringContaining("fullName") });

    const db = await inspect(path);
    expect(db.all("SELECT * FROM customers")).toEqual([]);
    expect(db.all("SELECT * FROM mutation_receipts")).toEqual([]);
  });

  it("treats each call as a read or a mutation according to the registry", async () => {
    const { service, path } = await freshBusinessFile();
    // A read needs no client mutation id; a mutation is refused without one.
    expect(await service.dispatch("customers.listCustomers", {}, "desktop")).toEqual([]);
    await expect(
      service.dispatch("customers.upsertCustomer", { fullName: "No Id", country: "GR" }, "desktop"),
    ).rejects.toMatchObject({ status: 400, code: "MUTATION_IDENTITY_REQUIRED" });
    await expect(
      service.dispatch("customers.upsertCustomer", { fullName: "Blank Id", country: "GR", clientMutationId: "   " }, "desktop"),
    ).rejects.toMatchObject({ status: 400, code: "MUTATION_IDENTITY_REQUIRED" });

    const db = await inspect(path);
    expect(db.all("SELECT * FROM customers")).toEqual([]);
  });

  it("refuses an unknown change source", async () => {
    const { service } = await freshBusinessFile();
    await expect(service.dispatch("customers.listCustomers", {}, "someone" as never)).rejects.toMatchObject({
      code: "INVALID_CHANGE_SOURCE",
    });
  });

  it("refuses a write whose handler skipped the mutation executor, so no retry can repeat it", async () => {
    const { service } = await freshBusinessFile();
    const handlers = localRpcHandlers as Record<string, unknown>;
    const real = handlers["notifications.markRead"];
    handlers["notifications.markRead"] = async () => ({ updated: 0 });
    try {
      await expect(
        service.dispatch("notifications.markRead", { clientMutationId: "c1" }, "desktop"),
      ).rejects.toMatchObject({ code: "MUTATION_WITHOUT_RECEIPT" });
    } finally {
      handlers["notifications.markRead"] = real;
    }
  });
});
