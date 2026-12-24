// Receivables aging over unpaid and partly paid customer sales, payments, and
// the payment reminder, which the app prepares for the owner's mail app or a
// printed letter and never sends. On a fresh business file through dispatch.
import { describe, expect, it } from "vitest";

import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import { agingOf } from "../../src/routes/receivables";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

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
  await addLocation(service, "HQ", "office");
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
        customerId: acme.publicId,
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
        customerId: beta.publicId,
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
  it("puts every sale older than 90 days in the last bucket", () => {
    const sale = (saleDate: string, amount: number) => ({
      customerId: null,
      currency: null,
      saleDate,
      amount,
      returnedAmount: 0,
      paymentStatus: "unpaid" as const,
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

  it("follows an issued invoice's due date for aging and Needs attention, falling back to 30 days when unset", async () => {
    const { service } = await receivablesFile();
    await mutate(service, "businessProfile.saveBusinessProfile", {
      companyName: "AR Test Ltd",
      address: "1 High Street",
      city: "London",
      postalCode: "SW1A 1AA",
      taxId: "GB123456789",
    });
    // SAL-RCV00001 is 10 days old (would be current under 30-day rule), issue with due date 2 days ago -> overdue (d30).
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-RCV00001", dueDate: daysAgo(2) });
    // SAL-RCV00002 is 45 days old (would be d30 under 30-day rule), issue with due date 10 days ahead -> current (not overdue).
    await mutate(service, "invoices.createCustomerSaleInvoice", { id: "SAL-RCV00002", dueDate: addDays(dateInTimeZone("UTC"), 10) });

    const aging = await call(service, "receivables.getAging");
    const acmeRow = aging.rows.find((row: { customerName: string }) => row.customerName === "Acme");
    expect(acmeRow).toMatchObject({ outstanding: 550, current: 150, d30: 100, d60: 0, d90: 300 });

    const reminders = (await call(service, "reminders.listReminders")).reminders as Array<{ category: string; entityId: string; date?: string }>;
    const overdueSales = reminders.filter((r) => r.category === "receivable").map((r) => r.entityId);
    expect(overdueSales).toContain("SAL-RCV00001");
    expect(overdueSales).not.toContain("SAL-RCV00002");
  });

  it("lists an invoiced sale from a week before its due date, late only from the day after, and takes no date from a draft or cancelled invoice", async () => {
    const { service, path, acme, sale } = await receivablesFile();
    await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "AR Test Ltd", address: "1 High Street", city: "London", postalCode: "SW1A 1AA", taxId: "GB123456789" });
    const invoiced = async (id: string, due: number, more: Record<string, unknown> = {}) => {
      await sale(id, acme.publicId, daysAgo(12), 100, "unpaid", 0);
      return mutate(service, "invoices.createCustomerSaleInvoice", { id, dueDate: daysAgo(-due), ...more });
    };
    await invoiced("SAL-DUE00008", 8);
    await invoiced("SAL-DUE00007", 7);
    await invoiced("SAL-DUE00000", 0);
    await invoiced("SAL-DUELATE1", -1);
    await invoiced("SAL-DUEDRAFT", 3, { draft: true });
    const cancelled = await invoiced("SAL-DUECANCL", 3);
    (await inspect(path, { writable: true })).run("UPDATE invoices SET cancelled_at = 1 WHERE public_id = ?", cancelled.publicId);

    const { reminders } = await call(service, "reminders.listReminders");
    const listed = reminders.filter((r: any) => r.entityId.startsWith("SAL-DUE")).map((r: any) => [r.entityId, r.severity, r.date, r.meta.overdue]);
    expect(listed.sort()).toEqual([
      ["SAL-DUE00000", "info", daysAgo(0), false],
      ["SAL-DUE00007", "info", daysAgo(-7), false],
      ["SAL-DUELATE1", "warning", daysAgo(1), true],
    ]);
  });
});

describe("the payment reminder", () => {
  it("returns the facts the window words the letter from: the customer, their address and what they owe", async () => {
    const { service, acme } = await receivablesFile();
    expect(await call(service, "receivables.getReminder", { customerId: acme.publicId })).toEqual({
      customerId: acme.publicId,
      customerName: "Acme",
      to: "ar@acme.example",
      owed: [{ currency: "GBP", amount: 550 }],
    });
  });

  it("writes each currency's amount with its own decimals and never adds currencies up", async () => {
    const { service, acme, sale } = await receivablesFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0, currency: "JPY" });
    await sale("SAL-RCV00006", acme.publicId, daysAgo(3), 1200, "unpaid", 0);
    expect((await call(service, "receivables.getReminder", { customerId: acme.publicId })).owed).toEqual([
      { currency: "GBP", amount: 550 },
      { currency: "JPY", amount: 1200 },
    ]);

    const aging = await call(service, "receivables.getAging");
    expect(aging.rows.filter((row: { customerId: string }) => row.customerId === acme.publicId)).toMatchObject([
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
    expect(await call(service, "receivables.getReminder", { customerId: beta.publicId })).toMatchObject({
      customerName: "Beta",
      to: "",
      owed: [{ currency: "GBP", amount: 80 }],
    });
  });

  it("writes nothing: no mutation record and no History entry", async () => {
    const { service, path, acme } = await receivablesFile();
    const db = await inspect(path);
    const counts = () => db.all("SELECT (SELECT count(*) FROM mutation_receipts) AS receipts, (SELECT count(*) FROM activity_log) AS history");
    const before = counts();

    await call(service, "receivables.getReminder", { customerId: acme.publicId });
    expect(counts()).toEqual(before);
  });

  it("is refused for a customer who owes nothing", async () => {
    const { service } = await receivablesFile();
    const paidUp = await mutate(service, "customers.upsertCustomer", { fullName: "Paid Guy", email: "p@x.example", country: "GBR" });
    await expect(call(service, "receivables.getReminder", { customerId: paidUp.publicId })).rejects.toMatchObject({
      status: 409,
      message: "This customer has no outstanding balance",
    });
  });
});
