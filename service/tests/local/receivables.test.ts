// Parity fixture ported from scripts/receivables-test.ts: receivables aging
// over unpaid and partly paid customer sales, payments, and the payment
// reminder, which the app prepares for the owner's mail app or a printed
// letter and never sends. On a fresh business file through dispatch.
import { describe, expect, it } from "vitest";

import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import type { LocalService } from "../../src/local/service";
import { agingOf } from "../../src/routes/receivables";
import { freshBusinessFile, inspect, changeSettings, versionOf } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

/** The business date `days` before today, in the business time zone (UTC here). */
const daysAgo = (days: number) => addDays(dateInTimeZone("UTC"), -days);

/**
 * Acme owes 100 (10 days), 150 of 200 (45 days) and 300 (200 days) and paid
 * 999; Beta, with no email, owes 80 (70 days). Amounts are in pounds.
 */
async function receivablesFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
  await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "GBP" });
  await mutate(service, "locations.upsertLocation", { name: "HQ", type: "office" });
  const customer = (fullName: string, email?: string) =>
    mutate(service, "customers.upsertCustomer", { customerType: "business", fullName, companyName: fullName, country: "GBR", ...(email ? { email } : {}) });
  const acme = await customer("Acme", "ar@acme.example");
  const beta = await customer("Beta");
  const work = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Work",
    defaultPrice: 100,
    itemType: "service",
    manualTemplate: { templateName: "Work" },
  });
  const sale = (id: string, customerId: string, date: string, price: number, paymentStatus: string, paidAmount: number) =>
    mutate(service, "customerSales.upsertCustomerSale", {
      id,
      customerId,
      date,
      paymentMethod: "transfer",
      paymentStatus,
      paidAmount,
      items: [{ catalogItemId: work.id, quantity: 1, unitPrice: price }],
    });
  await sale("SAL-RCV00001", acme.publicId, daysAgo(10), 100, "unpaid", 0);
  await sale("SAL-RCV00002", acme.publicId, daysAgo(45), 200, "partial", 50);
  await sale("SAL-RCV00003", acme.publicId, daysAgo(200), 300, "unpaid", 0);
  await sale("SAL-RCV00004", acme.publicId, daysAgo(5), 999, "paid", 999);
  await sale("SAL-RCV00005", beta.publicId, daysAgo(70), 80, "unpaid", 0);
  return { ...file, acme, beta, work, sale };
}

describe("receivables aging", () => {
  it("groups open balances by customer and age bucket, largest first, leaving paid sales out", async () => {
    const { service, acme, beta } = await receivablesFile();
    const aging = await call(service, "receivables.getAging");

    expect(aging.rows).toEqual([
      {
        customerPublicId: acme.publicId,
        customerName: "Acme",
        customerEmail: "ar@acme.example",
        currency: "GBP",
        outstanding: 550,
        current: 100,
        d30: 150,
        d60: 0,
        d90: 300,
        oldestDays: 200,
        openCount: 3,
      },
      {
        customerPublicId: beta.publicId,
        customerName: "Beta",
        customerEmail: null,
        currency: "GBP",
        outstanding: 80,
        current: 0,
        d30: 0,
        d60: 80,
        d90: 0,
        oldestDays: 70,
        openCount: 1,
      },
    ]);
    expect(aging.totals).toEqual([{ currency: "GBP", outstanding: 630, current: 100, d30: 150, d60: 80, d90: 300 }]);
  });

  it("recording a payment on a sale lowers the customer's balance", async () => {
    const { service, acme, work } = await receivablesFile();
    const balance = async () => (await call(service, "customers.getCreditStatus", { customerId: acme.publicId })).outstanding;
    expect(await balance()).toBe(550);

    // Acme pays 150 more on the 200 sale (now settled) and 40 on the 100 one.
    const pay = async (id: string, date: string, price: number, paymentStatus: string, paidAmount: number) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        id,
        expectedVersion: await versionOf(service, "customerSales.listCustomerSales", id),
        customerId: acme.publicId,
        date,
        paymentMethod: "transfer",
        paymentStatus,
        paidAmount,
        items: [{ catalogItemId: work.id, quantity: 1, unitPrice: price }],
      });
    await pay("SAL-RCV00002", daysAgo(45), 200, "paid", 200);
    await pay("SAL-RCV00001", daysAgo(10), 100, "partial", 40);

    expect(await balance()).toBe(360);
    const row = (await call(service, "receivables.getAging")).rows[0];
    expect(row).toMatchObject({ customerName: "Acme", outstanding: 360, current: 60, d30: 0, d90: 300, openCount: 2 });
  });
});

describe("the aging buckets", () => {
  // Regression: the over-90 total once left out sales 91 to 120 days old, which sat in a bucket of their own.
  it("puts every sale older than 90 days in the 90+ bucket", () => {
    const sale = (saleDate: string, amount: number) => ({
      customerId: null,
      currency: null,
      saleDate,
      amount,
      paymentStatus: "unpaid",
      paidAmount: 0,
      deletedAt: null,
    });
    const today = "2026-06-30";
    const { totals } = agingOf(
      [sale(addDays(today, -30), 1), sale(addDays(today, -31), 2), sale(addDays(today, -91), 4), sale(addDays(today, -100), 8), sale(addDays(today, -200), 16)],
      [],
      today,
      "EUR",
    );
    expect(totals).toEqual([{ currency: "EUR", outstanding: 31, current: 1, d30: 2, d60: 0, d90: 28 }]);
  });
});

describe("the payment reminder", () => {
  it.each([
    ["de", /^Zahlungserinnerung/],
    ["fr", /^Rappel de paiement/],
    ["es", /^Recordatorio de pago/],
    ["it", /^Sollecito di pagamento/],
  ] as const)("is prepared in %s too (SPE-9)", async (language, subject) => {
    const { service, acme } = await receivablesFile();
    expect(await call(service, "receivables.getReminder", { customerId: acme.publicId, language })).toMatchObject({
      language,
      subject: expect.stringMatching(subject),
      body: expect.stringContaining("Acme"),
    });
  });

  it("is prepared in the chosen document language, naming the customer and the outstanding amount", async () => {
    const { service, acme } = await receivablesFile();
    const english = await call(service, "receivables.getReminder", { customerId: acme.publicId, language: "en" });
    expect(english).toMatchObject({ customerId: acme.publicId, customerName: "Acme", to: "ar@acme.example", owed: [{ currency: "GBP", amount: 550 }], language: "en" });
    expect(english.subject).toBe("Payment reminder: £550.00 outstanding");
    expect(english.body).toContain("Dear Acme,");
    expect(english.body).toContain("an outstanding balance of £550.00");

    const greek = await call(service, "receivables.getReminder", { customerId: acme.publicId, language: "el" });
    expect(greek).toMatchObject({ customerName: "Acme", owed: [{ currency: "GBP", amount: 550 }], language: "el" });
    const spaced = (text: string) => text.replace(/\s/g, " "); // the amount's space is a no-break one
    expect(spaced(greek.subject)).toBe("Υπενθύμιση πληρωμής: υπόλοιπο 550,00 £");
    expect(greek.body).toContain("Αγαπητέ/ή Acme,");
    expect(spaced(greek.body)).toContain("ανεξόφλητο υπόλοιπο 550,00 £");
  });

  it("writes each currency's amount with its own decimals and never adds currencies up (STA-19)", async () => {
    const { service, acme, sale } = await receivablesFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "JPY" });
    await sale("SAL-RCV00006", acme.publicId, daysAgo(3), 1200, "unpaid", 0);
    const english = await call(service, "receivables.getReminder", { customerId: acme.publicId, language: "en" });
    expect(english.subject).toBe("Payment reminder: £550.00 + ¥1,200 outstanding");

    const aging = await call(service, "receivables.getAging");
    expect(aging.rows.filter((row: { customerPublicId: string }) => row.customerPublicId === acme.publicId)).toMatchObject([
      { currency: "JPY", outstanding: 1200, openCount: 1 },
      { currency: "GBP", outstanding: 550, openCount: 3 },
    ]);
    expect(aging.totals.map((total: { currency: string; outstanding: number }) => [total.currency, total.outstanding])).toEqual([
      ["GBP", 630],
      ["JPY", 1200],
    ]);
  });

  it("is prepared for a customer with no email too, for a printed letter", async () => {
    const { service, beta } = await receivablesFile();
    expect(await call(service, "receivables.getReminder", { customerId: beta.publicId, language: "en" })).toMatchObject({
      customerName: "Beta",
      to: "",
      owed: [{ currency: "GBP", amount: 80 }],
    });
  });

  it("writes nothing: no mutation record, no History entry and no external-effect record", async () => {
    const { service, path, acme } = await receivablesFile();
    const db = await inspect(path);
    const counts = () => db.all("SELECT (SELECT count(*) FROM mutation_receipts) AS receipts, (SELECT count(*) FROM activity_log) AS history");
    const before = counts();

    await call(service, "receivables.getReminder", { customerId: acme.publicId, language: "en" });
    expect(counts()).toEqual(before);
    // The business file has no table for external effects at all.
    expect(db.all("SELECT name FROM sqlite_master WHERE name LIKE '%external%' OR name LIKE '%intent%'")).toEqual([]);
  });

  it("is refused for a customer who owes nothing", async () => {
    const { service } = await receivablesFile();
    const paidUp = await mutate(service, "customers.upsertCustomer", { fullName: "Paid Guy", email: "p@x.example", country: "GBR" });
    await expect(call(service, "receivables.getReminder", { customerId: paidUp.publicId, language: "en" })).rejects.toMatchObject({
      status: 409,
      message: "This customer has no outstanding balance",
    });
  });

  it("has no send operation", async () => {
    const { service, acme } = await receivablesFile();
    await expect(mutate(service, "receivables.sendReminder", { customerId: acme.publicId })).rejects.toMatchObject({ code: "RPC_NOT_FOUND" });
  });
});
