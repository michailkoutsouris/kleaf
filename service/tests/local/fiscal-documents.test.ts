// Seam 1: recorded fiscal documents on a fresh business file (spec stories 73
// and 74). The owner records a tax document issued outside the app (through
// the tax authority's own app, a provider or a fiscal device) by its channel,
// number and authority mark, against the sale or business document it covers.
// The app never transmits anything: there are no credentials, transmission
// records or transmission-derived invoice fields.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { PROFILE } from "./document-fixture";
import { freshBusinessFile, inspect, changeSettings, versionOf } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

describe("tax-authority transmission", () => {
  it("is gone from the business file: no credentials or transmissions table, and invoices carry no transmission fields", async () => {
    const { path } = await freshBusinessFile();
    const db = await inspect(path);

    const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
    expect(tables).toContain("invoices");
    expect(tables.filter((name) => /mydata|transmission|credential/.test(name))).toEqual([]);
    const invoiceColumns = db.all("SELECT name FROM pragma_table_info('invoices')").map((c) => c.name);
    expect(invoiceColumns).toContain("document_number");
    for (const column of ["mydata_status", "mydata_uid", "mydata_qr_url", "mydata_submitted_at", "mydata_error", "mydata_mark"]) {
      expect(invoiceColumns).not.toContain(column);
    }
  });
});

/** A business file with one customer sale SAL-FIS00001, and its sales invoice. */
async function salesFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "EUR" });
  await mutate(service, "businessProfile.saveBusinessProfile", PROFILE);
  await mutate(service, "locations.upsertLocation", { name: "Shop", type: "store" });
  const coffee = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Coffee",
    defaultPrice: 3,
    itemType: "service",
    manualTemplate: { templateName: "Coffee" },
  });
  await mutate(service, "customerSales.upsertCustomerSale", {
    id: "SAL-FIS00001",
    date: "2026-11-20",
    paymentMethod: "cash",
    items: [{ catalogItemId: coffee.id, quantity: 2, unitPrice: 3 }],
  });
  const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-FIS00001" });
  return { ...file, invoice };
}

const receipt = { channel: "authority_app", documentNumber: "ΑΛΠ-1042", authorityMark: "400001234567890" };

describe("recording a fiscal document", () => {
  it("stores its channel, number and authority mark against a sale, and it can be edited and deleted", async () => {
    const { service } = await salesFile();

    const recorded = await mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, saleId: "SAL-FIS00001" });
    expect(recorded).toEqual({
      id: expect.stringMatching(/^FDC-/),
      channel: "authority_app",
      documentNumber: "ΑΛΠ-1042",
      authorityMark: "400001234567890",
      saleId: "SAL-FIS00001",
      invoiceId: null,
      version: 1,
      createdAt: expect.any(Number),
      updatedAt: expect.any(Number),
    });
    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" })).toEqual([recorded]);

    const edited = await mutate(service, "fiscalDocuments.upsertFiscalDocument", {
      id: recorded.id,
      channel: "fiscal_device",
      documentNumber: "Z-0007/118",
      authorityMark: "400001234567891",
      expectedVersion: 1,
    });
    expect(edited).toMatchObject({ id: recorded.id, channel: "fiscal_device", documentNumber: "Z-0007/118", authorityMark: "400001234567891", saleId: "SAL-FIS00001", version: 2 });
    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" })).toEqual([edited]);

    expect(await mutate(service, "fiscalDocuments.deleteFiscalDocument", { id: recorded.id })).toEqual({ success: true });
    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" })).toEqual([]);
  });

  it("stores one against a business document, listed with that document and not with its sale", async () => {
    const { service, invoice } = await salesFile();

    const provider = await mutate(service, "fiscalDocuments.upsertFiscalDocument", {
      channel: "provider",
      documentNumber: " INV-PRV-88 ",
      authorityMark: " 400009999999999 ",
      invoiceId: invoice.id,
    });
    expect(provider).toMatchObject({ channel: "provider", documentNumber: "INV-PRV-88", authorityMark: "400009999999999", saleId: null, invoiceId: invoice.id });
    const device = await mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, channel: "fiscal_device", invoiceId: invoice.id });

    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { invoiceId: invoice.id })).toEqual([provider, device]);
    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" })).toEqual([]);
  });

  it("creates no duplicate when a client mutation id is repeated", async () => {
    const { service } = await salesFile();
    const submit = { ...receipt, saleId: "SAL-FIS00001", clientMutationId: "record-receipt-1042" };

    const first = await call(service, "fiscalDocuments.upsertFiscalDocument", submit);
    expect(await call(service, "fiscalDocuments.upsertFiscalDocument", submit)).toEqual(first);
    expect(await call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" })).toEqual([first]);
  });

  it("refuses an unknown channel, a blank number or mark, both or neither covered document, and a missing sale", async () => {
    const { service, invoice } = await salesFile();
    for (const args of [
      { ...receipt, channel: "tax_authority_confirmed", saleId: "SAL-FIS00001" },
      { ...receipt, documentNumber: "  ", saleId: "SAL-FIS00001" },
      { ...receipt, authorityMark: "", saleId: "SAL-FIS00001" },
      { ...receipt, saleId: "SAL-FIS00001", invoiceId: invoice.id },
    ]) {
      await expect(mutate(service, "fiscalDocuments.upsertFiscalDocument", args)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    await expect(mutate(service, "fiscalDocuments.upsertFiscalDocument", receipt)).rejects.toMatchObject({
      status: 400,
      message: "Choose the sale or business document the fiscal document covers",
    });
    await expect(mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, saleId: "SAL-MISSING1" })).rejects.toMatchObject({
      status: 404,
    });
    expect(await call(service, "fiscalDocuments.listFiscalDocuments")).toEqual([]);
  });
});

describe("History", () => {
  it("records recording, editing and deleting with the desktop app as change source, and undoes each", async () => {
    const { service } = await salesFile();
    const listed = () => call(service, "fiscalDocuments.listFiscalDocuments", { saleId: "SAL-FIS00001" });
    const recorded = await mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, saleId: "SAL-FIS00001" });
    await mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, id: recorded.id, expectedVersion: await versionOf(service, "fiscalDocuments.listFiscalDocuments", recorded.id), authorityMark: "400001234567899" });
    await mutate(service, "fiscalDocuments.deleteFiscalDocument", { id: recorded.id });

    const entries = ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "fiscal_document").reverse();
    expect(entries.map((e) => [e.action, e.changeSource, e.reversible, e.entityPublicId, e.entityLabel])).toEqual([
      ["create", "desktop", true, recorded.id, "ΑΛΠ-1042"],
      ["update", "desktop", true, recorded.id, "ΑΛΠ-1042"],
      ["delete", "desktop", true, recorded.id, "ΑΛΠ-1042"],
    ]);
    const undo = (id: string) => mutate(service, "activity.reverse", { id });

    expect(await undo(entries[2].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([expect.objectContaining({ id: recorded.id, authorityMark: "400001234567899" })]);
    expect(await undo(entries[1].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([expect.objectContaining({ id: recorded.id, authorityMark: "400001234567890" })]);
    expect(await undo(entries[0].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([]);
    expect(((await call(service, "activity.list")).entries as any[]).filter((e) => e.action === "reverse").map((e) => e.changeSource)).toEqual([
      "desktop",
      "desktop",
      "desktop",
    ]);
  });

  it("refuses to undo a sale's recording while a recorded fiscal document covers it", async () => {
    const { service, invoice } = await salesFile();
    await mutate(service, "invoices.deleteInvoice", { id: invoice.id });
    await mutate(service, "fiscalDocuments.upsertFiscalDocument", { ...receipt, saleId: "SAL-FIS00001" });
    const saleCreated = ((await call(service, "activity.list")).entries as any[]).find((e) => e.entityType === "customer_sale" && e.action === "create");

    expect(await mutate(service, "activity.reverse", { id: saleCreated.id })).toMatchObject({
      reversed: false,
      reason: "blocked",
      blockers: [{ label: "Recorded fiscal document", count: 1 }],
    });
  });
});
