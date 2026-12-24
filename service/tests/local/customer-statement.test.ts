// A customer's account between two days (receivables.getStatement): every sale, return, payment and
// refund on its own day, one account per currency, closing at what the customer owes.
import { describe, expect, it, vi } from "vitest";

import { documentsFile } from "./document-fixture";
import { call, mutate, refused } from "./helpers";

async function account() {
  const file = await documentsFile();
  const { service, business, consulting } = file;
  const sell = (date: string, quantity: number, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.upsertCustomerSale", { customerId: business.publicId, date, paymentMethod: "transfer", paymentStatus: "unpaid", items: [{ catalogItemId: consulting.id, quantity, unitPrice: 100 }], ...more } as never) as Promise<any>;
  const pay = (sale: any, date: string, amount: number, reference = "") =>
    mutate(service, "customerSales.recordPayment", { id: sale.id, expectedVersion: sale.version, date, amount, paymentMethod: "transfer", reference }) as Promise<any>;
  const statement = async (from: string | null, to: string | null) => (await call(service, "receivables.getStatement", { customerId: business.publicId, from, to })) as any;
  const owes = async () => ((await call(service, "receivables.getAging")) as any).totals.map((total: any) => total.outstanding);
  return { ...file, sell, pay, statement, owes };
}

const rows = (one: any) => one.entries.map((entry: any) => [entry.date, entry.kind, entry.amount, entry.balance]);

describe("a customer's statement", () => {
  it("lists sales, returns, payments and refunds with the balance after each, and closes at what is owed", async () => {
    const { service, sell, pay, statement, owes } = await account();
    const first = await pay(await sell("2026-01-10", 2), "2026-02-05", 150, "TR-1");
    const second = await sell("2026-02-05", 1, { paymentStatus: "paid" });
    const invoice = (await mutate(service, "invoices.createCustomerSaleInvoice", { id: second.id, dueDate: "2026-03-05" } as never)) as any;
    const back = (await mutate(service, "customerSales.recordReturn", { id: second.id, expectedVersion: second.version, date: "2026-02-20", refundMethod: "cash", lines: [{ id: second.items[0].id, quantity: 1 }] } as never)) as any;
    const note = (await mutate(service, "invoices.createCreditNote", { id: invoice.id, returnId: back.returnId } as never)) as any;

    const { customer, accounts } = await statement("2026-02-01", "2026-12-31");
    expect(customer).toMatchObject({ name: "Acme" });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ currency: "EUR", opening: 200, charged: 200, credited: 350, closing: 50 });
    expect(rows(accounts[0])).toEqual([
      ["2026-02-05", "sale", 100, 300], ["2026-02-05", "payment", -150, 150], ["2026-02-05", "payment", -100, 50],
      ["2026-02-20", "return", -100, -50], ["2026-02-20", "refund", 100, 50],
    ]);
    expect(accounts[0].entries).toMatchObject([
      { saleId: second.id, documentNumber: invoice.documentNumber, dueDate: "2026-03-05" }, { saleId: first.id, reference: "TR-1", paymentMethod: "transfer" }, {},
      { documentNumber: note.documentNumber }, { paymentMethod: "cash" },
    ]);
    expect(await owes()).toEqual([50]);
    // Without a first day, it starts with the first thing sold.
    expect(await statement(null, "2026-01-31")).toMatchObject({ from: "2026-01-10", accounts: [{ opening: 0, closing: 200 }] });
    // A period with nothing in it still says what was owed; one before the first sale says nothing.
    expect((await statement("2026-06-01", "2026-06-30")).accounts).toMatchObject([{ opening: 50, entries: [], closing: 50 }]);
    expect((await statement("2025-01-01", "2025-12-31")).accounts).toEqual([]);
  });

  it("keeps each currency's account apart, and leaves out deleted sales and other customers'", async () => {
    const { service, business, individual, consulting, sell, statement } = await account();
    await sell("2026-01-10", 1);
    const gone = await sell("2026-01-11", 5);
    await mutate(service, "customerSales.deleteCustomerSale", { id: gone.id, expectedVersion: gone.version });
    await mutate(service, "customerSales.upsertCustomerSale", { customerId: individual.publicId, date: "2026-01-12", paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: consulting.id, quantity: 7 }] } as never);
    const quote = (await mutate(service, "quotes.upsertQuote", { customerId: business.publicId, currency: "USD", issueDate: "2026-01-15", items: [{ catalogItemId: consulting.id, quantity: 3, unitPrice: 100 }] } as never)) as any;
    await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: quote.version, saleDate: "2026-01-20", paymentMethod: "transfer" } as never);
    expect((await statement("2026-01-01", "2026-01-31")).accounts.map((one: any) => [one.currency, one.closing, one.entries.length])).toEqual([["EUR", 100, 1], ["USD", 300, 1]]);
    expect(await refused(statement("2026-02-01", "2026-01-01"))).toMatchObject({ status: 400, message: "The from date must not be after the to date" });
  });

  it("without a last day takes what is dated ahead too, as Receivables does", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z"), toFake: ["Date"] });
    try {
      const { sell, pay, statement, owes } = await account();
      await pay(await sell("2026-12-01", 1), "2026-12-30", 40);
      expect(await statement(null, "2026-12-24")).toMatchObject({ to: "2026-12-24", accounts: [{ closing: 100 }] });
      expect(await statement(null, null)).toMatchObject({ from: "2026-12-01", to: "2026-12-30", accounts: [{ closing: 60 }] });
      expect(await owes()).toEqual([60]);
      // With nothing dated ahead it runs to today, and a later first day ends on itself.
      expect(await statement("2027-01-05", null)).toMatchObject({ from: "2027-01-05", to: "2027-01-05", accounts: [{ opening: 60, entries: [] }] });
    } finally {
      vi.useRealTimers();
    }
  });

  it("can still be read for a deleted customer who owes, by name", async () => {
    const { service, business, sell, statement } = await account();
    await sell("2026-01-10", 1);
    await mutate(service, "customers.deleteCustomer", { id: business.publicId, expectedVersion: ((await call(service, "customers.getCustomer", { id: business.publicId })) as any).version } as never);
    expect(((await call(service, "receivables.getAging")) as any).rows).toMatchObject([{ customerName: "Acme", outstanding: 100 }]);
    expect(await statement("2026-01-01", "2026-12-31")).toMatchObject({ customer: { name: "Acme" }, accounts: [{ closing: 100 }] });
    expect(await call(service, "receivables.getReminder", { customerId: business.publicId })).toMatchObject({ customerName: "Acme", owed: [{ amount: 100 }] });
  });
});
