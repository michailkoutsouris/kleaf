// A field's bound lives in its argument schema alone: the handler takes what
// passes as given, so a value out of bounds is refused at dispatch, never
// clamped.
import { describe, expect, it } from "vitest";

import { MONEY_MAX } from "../../../src/shared/currency";
import { call, mutate as write, freshBusinessFile } from "./helpers";

describe("argument bounds", () => {
  it("refuse a blank required name, trimming it first", async () => {
    const { service } = await freshBusinessFile();
    await expect(write(service, "locations.upsertLocation", { name: "   " })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("name: Name is required"),
    });
    const saved = await write(service, "locations.upsertLocation", { name: "  Shop  " });
    expect(saved.name).toBe("Shop");
  });

  it("refuse a page size over the list's cap instead of cutting it down", async () => {
    const { service } = await freshBusinessFile();
    await expect(call(service, "activity.list", { limit: 301 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(call(service, "activity.list", { limit: 300 })).resolves.toMatchObject({ entries: [] });
  });

  it("refuse an expectedVersion that is not a whole number from 1", async () => {
    const { service } = await freshBusinessFile();
    for (const expectedVersion of [0, 1.5]) {
      await expect(write(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", expectedVersion })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: expect.stringContaining("expectedVersion"),
      });
    }
  });

  it("refuse a date or a date-time that is not one, as an agent with no form could send", async () => {
    const { service } = await freshBusinessFile();
    await expect(write(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", inspectionDueDate: "banana" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("inspectionDueDate"),
    });
    await expect(write(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", inspectionDueDate: "2026-02-30" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(call(service, "calendar.listCalendarPageData", { from: "next week" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(call(service, "calendar.listCalendarPageData", { from: "2026-03-01T00:00:00.000Z", to: "2026-04-01" })).resolves.toBeDefined();
  });

  it("refuse a mileage out of range on every vehicle write", async () => {
    const { service } = await freshBusinessFile();
    await expect(
      write(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", mileage: -1 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("take every payment method (sale, quote, invoice, purchase order) only from the one vocabulary", async () => {
    const { service } = await freshBusinessFile();
    await expect(
      write(service, "customerSales.upsertCustomerSale", { date: "2026-03-01", paymentMethod: "bank_transfer", items: [] }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining("paymentMethod") });
    await expect(write(service, "quotes.convertToSale", { id: "QUO-1", paymentMethod: "cheque" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("paymentMethod"),
    });
    await expect(write(service, "invoices.createRepairOrderInvoice", { id: "ROR-1", paymentMethod: "bank_transfer" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("paymentMethod"),
    });
    await expect(write(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: "SUP-1", paymentMethod: "bank_transfer" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("paymentMethod"),
    });
  });

  it("take a typed amount only up to the window's MONEY_MAX, and a rate only up to 100", async () => {
    const { service } = await freshBusinessFile();
    await expect(write(service, "customers.upsertCustomer", { fullName: "A", creditLimit: MONEY_MAX + 1 })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("creditLimit"),
    });
    await expect(write(service, "settings.updateProcurementSettings", { poApprovalThreshold: MONEY_MAX + 1 })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("poApprovalThreshold"),
    });
    await expect(write(service, "settings.saveTaxCode", { label: { en: "Bad" }, rate: 101, kind: "standard", note: {}, applyOnTop: false })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("rate"),
    });
  });

  it("take the accountant export's dates only as real calendar dates", async () => {
    const { service } = await freshBusinessFile();
    await expect(call(service, "accountant.getExport", { from: "2026-02-30", to: "2026-03-31" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
