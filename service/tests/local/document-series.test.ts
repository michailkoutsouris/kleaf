// Seam 1 document-series suite (spec stories 66-68): each of the five kinds of
// business document numbers from its own document series, with the prefix the
// owner sets and an optional yearly restart in the business time zone, the
// number allocated inside the write transaction that issues the document.
import { afterEach, describe, expect, it, vi } from "vitest";

import { call, documentsFile as seriesFile, mutate } from "./document-fixture";
import { inspect, changeSettings } from "./helpers";

afterEach(() => vi.useRealTimers());

describe("each kind of business document", () => {
  it("numbers from its own document series", async () => {
    const { service, business, individual, consulting, sale } = await seriesFile();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id });
    const receipt = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(individual)).id });
    const second = await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id });
    const credit = await mutate(service, "invoices.createCreditNote", { id: invoice.id });
    const delivery = await mutate(service, "invoices.createDeliveryNote", { id: (await sale(business)).id });
    const quote = await mutate(service, "quotes.upsertQuote", {
      customerId: business.publicId,
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });

    expect([invoice, second, receipt, credit, delivery].map((d) => [d.documentKind, d.documentNumber])).toEqual([
      ["invoice", "INV-00001"],
      ["invoice", "INV-00002"],
      ["receipt", "RCT-00001"],
      ["credit_note", "CRN-00001"],
      ["delivery_note", "DLN-00001"],
    ]);
    expect(quote.documentNumber).toBe("QUO-00001");
  });

  it("puts a changed prefix on the next number, which continues the series", async () => {
    const { service, business, sale } = await seriesFile();
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id });

    const saved = await changeSettings(service, "settings.saveDocumentSeries", { kind: "invoice", prefix: "A/26", yearlyReset: false });
    expect(saved.documentSeries).toEqual([
      { kind: "invoice", prefix: "A/26", yearlyReset: false },
      { kind: "receipt", prefix: "RCT", yearlyReset: false },
      { kind: "credit_note", prefix: "CRN", yearlyReset: false },
      { kind: "delivery_note", prefix: "DLN", yearlyReset: false },
      { kind: "quote", prefix: "QUO", yearlyReset: false },
    ]);
    expect((await call(service, "settings.getSettings")).documentSeries).toEqual(saved.documentSeries);
    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).documentNumber).toBe("A/26-00002");
  });
});

describe("a document series that restarts each year", () => {
  it("numbers the first document dated in a new year in the business time zone from 1", async () => {
    const { service, business, consulting } = await seriesFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "Europe/Athens" });
    await changeSettings(service, "settings.saveDocumentSeries", { kind: "quote", prefix: "QUO", yearlyReset: true });
    const quote = async () =>
      (await mutate(service, "quotes.upsertQuote", { customerId: business.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] }))
        .documentNumber;
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(new Date("2026-12-31T21:00:00Z")); // 23:00 on New Year's Eve in Athens
    expect([await quote(), await quote()]).toEqual(["QUO-2026-00001", "QUO-2026-00002"]);
    vi.setSystemTime(new Date("2026-12-31T22:30:00Z")); // still 2026 in UTC, 00:30 on 1 January in Athens
    expect([await quote(), await quote()]).toEqual(["QUO-2027-00001", "QUO-2027-00002"]);
  });

  it("restarts by the document's date, and a series that doesn't restart continues", async () => {
    const { service, business, individual, sale } = await seriesFile();
    await changeSettings(service, "settings.saveDocumentSeries", { kind: "invoice", prefix: "INV", yearlyReset: true });
    const issue = async (customer: { publicId: string }, date: string) =>
      (await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(customer, date)).id })).documentNumber;

    expect(await issue(business, "2026-12-30")).toBe("INV-2026-00001");
    expect(await issue(business, "2026-12-31")).toBe("INV-2026-00002");
    expect(await issue(business, "2027-01-01")).toBe("INV-2027-00001");
    expect(await issue(individual, "2026-12-31")).toBe("RCT-00001");
    expect(await issue(individual, "2027-01-01")).toBe("RCT-00002");
  });

  it("continues where it left off once the yearly restart is turned off", async () => {
    const { service, business, sale } = await seriesFile();
    const issue = async (date: string) =>
      (await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business, date)).id })).documentNumber;
    expect(await issue("2026-06-01")).toBe("INV-00001");

    await changeSettings(service, "settings.saveDocumentSeries", { kind: "invoice", prefix: "INV", yearlyReset: true });
    expect(await issue("2026-07-01")).toBe("INV-2026-00001");
    await changeSettings(service, "settings.saveDocumentSeries", { kind: "invoice", prefix: "INV", yearlyReset: false });
    expect(await issue("2027-01-01")).toBe("INV-00002");
  });
});

describe("documents issued at the same time", () => {
  it("take every number once, skipping none", async () => {
    const { service, business, individual, sale } = await seriesFile();
    const sales = [];
    for (let n = 0; n < 6; n++) sales.push((await sale(n % 3 === 2 ? individual : business)).id);

    const issued = await Promise.all(sales.map((id) => mutate(service, "invoices.createCustomerSaleInvoice", { id })));

    expect(issued.map((d) => d.documentNumber).sort()).toEqual(["INV-00001", "INV-00002", "INV-00003", "INV-00004", "RCT-00001", "RCT-00002"]);
  });

  it("return the same document and number for a repeated client mutation id, using no other number", async () => {
    const { service, path, business, sale } = await seriesFile();
    const args = { id: (await sale(business)).id, clientMutationId: "issue-once" };

    const [first, second] = await Promise.all([
      call(service, "invoices.createCustomerSaleInvoice", args),
      call(service, "invoices.createCustomerSaleInvoice", args),
    ]);
    expect(second).toEqual(first);
    expect(await call(service, "invoices.createCustomerSaleInvoice", args)).toEqual(first);
    expect(first.documentNumber).toBe("INV-00001");
    expect((await mutate(service, "invoices.createCustomerSaleInvoice", { id: (await sale(business)).id })).documentNumber).toBe("INV-00002");
    expect((await inspect(path)).all("SELECT series, last_number FROM invoice_sequences")).toEqual([{ series: "invoice", last_number: 2 }]);
  });
});
