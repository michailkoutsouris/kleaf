import { describe, expect, it } from "vitest";

import { localRpcHandlers, rpcHandlers } from "../../src/routes/registry";
import { freshBusinessFile, inspect } from "./helpers";

describe("dispatch", () => {
  it("refuses an RPC name missing from the registry", async () => {
    const { service } = await freshBusinessFile();
    await expect(service.dispatch("customers.dropEverything", {}, "desktop")).rejects.toMatchObject({
      status: 404,
      code: "RPC_NOT_FOUND",
    });
  });

  it("refuses billing, credit, admin and enterprise-lead RPCs as unknown", async () => {
    const { service } = await freshBusinessFile();
    for (const name of [
      "billing.getEntitlements",
      "billing.getCreditMeter",
      "billing.listLedger",
      "billing.createCheckout",
      "billing.createPortalSession",
      "billing.cancelSubscription",
      "billing.createTopUp",
      "admin.listOrgs",
      "enterprise.submitLead",
    ]) {
      await expect(service.dispatch(name, { clientMutationId: "c1" }, "desktop"), name).rejects.toMatchObject({
        status: 404,
        code: "RPC_NOT_FOUND",
      });
    }
  });

  it("has no online lookup operation", async () => {
    const { service } = await freshBusinessFile();
    for (const name of [
      "external.lookupByAfm",
      "businessRegistry.lookup",
      "address.autocomplete",
      "address.place",
      "media.avatarSource",
    ]) {
      await expect(service.dispatch(name, {}, "desktop"), name).rejects.toMatchObject({
        status: 404,
        code: "RPC_NOT_FOUND",
      });
    }
  });

  it("has no upload-URL operation: files travel inside the mutation that stores them", async () => {
    const { service } = await freshBusinessFile();
    await expect(service.dispatch("media.generateAvatarUploadUrl", {}, "desktop")).rejects.toMatchObject({
      status: 404,
      code: "RPC_NOT_FOUND",
    });
  });

  it("has no bug-report or feature-request operation: issues go to the public tracker", async () => {
    const { service } = await freshBusinessFile();
    for (const name of [
      "feedback.submitBugReport",
      "feedback.listBugReports",
      "feedback.submitFeatureRequest",
      "feedback.listFeatureRequests",
    ]) {
      await expect(
        service.dispatch(name, { title: "Crash", clientMutationId: "c1" }, "desktop"),
        name,
      ).rejects.toMatchObject({ status: 404, code: "RPC_NOT_FOUND" });
    }
  });

  it("has no scheduled report or alert email: no schedule operation and no schedule table", async () => {
    const { service, path } = await freshBusinessFile();
    for (const name of ["schedules.listSchedules", "schedules.saveSchedule", "schedules.deleteSchedule", "schedules.runNow"]) {
      await expect(service.dispatch(name, { clientMutationId: "c1" }, "desktop"), name).rejects.toMatchObject({
        status: 404,
        code: "RPC_NOT_FOUND",
      });
    }
    const db = await inspect(path);
    expect(db.all("SELECT name FROM sqlite_master WHERE name LIKE '%schedule%'")).toEqual([]);
  });

  it("refuses registered RPCs that do not run on the business file yet", async () => {
    const { service } = await freshBusinessFile();
    // Whatever is still registered only for the web-era Worker.
    const notPorted = Object.keys(rpcHandlers)[0];
    expect(localRpcHandlers[notPorted]).toBeUndefined();
    await expect(service.dispatch(notPorted, {}, "desktop")).rejects.toMatchObject({
      status: 501,
      code: "RPC_NOT_AVAILABLE",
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

    const db = await inspect(path);
    expect(db.all("SELECT * FROM customers")).toEqual([]);
  });

  it("refuses an unknown change source", async () => {
    const { service } = await freshBusinessFile();
    await expect(service.dispatch("customers.listCustomers", {}, "someone" as never)).rejects.toMatchObject({
      code: "INVALID_CHANGE_SOURCE",
    });
  });
});
