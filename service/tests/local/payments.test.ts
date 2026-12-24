// What is paid of a sale, an order or an expense: its payments, the sums the record keeps of them,
// their undo, and the register closure of the day they came in (src/local/payments.ts).
import { describe, expect, it } from "vitest";

import { call, changeSettings, addLocation, freshBusinessFile, inspect, mutate, refused, saveCustomer } from "./helpers";

type Service = Awaited<ReturnType<typeof freshBusinessFile>>["service"];

/** A business file with a customer, a wash of 20 and a supplier; `sell` records a sale of `quantity` washes. */
async function shop() {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const customer = await saveCustomer(service, "Eleni");
  const wash = await mutate(service, "catalog.upsertCatalogItem", { customName: "Wash", defaultPrice: 20, itemType: "service", unitLabel: "service", manualTemplate: { templateName: "Wash" } });
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Aegean Parts" });
  const items = (quantity: number, id?: string) => [{ ...(id ? { id } : {}), catalogItemId: wash.id, quantity, unitPrice: 20 }];
  const sell = (quantity: number, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.upsertCustomerSale", { customerId: customer.publicId, date: "2026-06-01", paymentMethod: "cash", items: items(quantity), ...more } as never);
  /** Saves the sale again with some of it changed. */
  const edit = (sale: any, more: Record<string, unknown>) =>
    mutate(service, "customerSales.upsertCustomerSale", {
      id: sale.id, expectedVersion: sale.version, customerId: customer.publicId, date: sale.date, paymentMethod: sale.paymentMethod, items: items(sale.items[0].quantity, sale.items[0].id), ...more,
    } as never);
  const pay = (sale: any, amount: number, more: Record<string, unknown> = {}) =>
    mutate(service, "customerSales.recordPayment", { id: sale.id, expectedVersion: sale.version, date: "2026-06-10", amount, ...(more.paymentId ? {} : { paymentMethod: "card" }), ...more } as never);
  return { ...file, wash, supplier, items, sell, edit, pay };
}

const saleNow = async (service: Service, id: string) => (await call(service, "customerSales.listCustomerSales")).find((sale: any) => sale.id === id) as any;
const latestEntry = async (service: Service, entityType: string) => (await call(service, "activity.list")).entries.find((entry: any) => entry.entityType === entityType && entry.action !== "reverse")!;
const undo = async (service: Service, entityType: string) => mutate(service, "activity.reverse", { id: (await latestEntry(service, entityType)).id });
const paid = (sale: any) => sale.payments.map(({ date, amount, paymentMethod }: any) => [date, amount, paymentMethod]);

describe("a sale's payments", () => {
  it("are one on the sale's date when it is paid as it is made, and none when it is not", async () => {
    const { sell } = await shop();
    const sale = await sell(5);
    expect(sale).toMatchObject({ amount: 100, paymentStatus: "paid", paidAmount: 100, version: 1 });
    expect(paid(sale)).toEqual([["2026-06-01", 100, "cash"]]);
    expect(paid(await sell(5, { paymentStatus: "partial", paidAmount: 30 }))).toEqual([["2026-06-01", 30, "cash"]]);
    expect(await sell(5, { paymentStatus: "unpaid" })).toMatchObject({ payments: [], paidAmount: 0, paymentStatus: "unpaid" });
    expect(await sell(5, { paymentStatus: "partial" })).toMatchObject({ payments: [], paymentStatus: "unpaid" });
  });

  it("are recorded, corrected and removed one by one, each with its day and method, and never more than is owed", async () => {
    const { sell, pay, service } = await shop();
    const sale = await sell(5, { paymentStatus: "unpaid" });
    const first = await pay(sale, 40, { paymentMethod: "cash", reference: " R-1 ", notes: "Deposit" });
    expect(first).toMatchObject({ version: 2, paidAmount: 40, paymentStatus: "partial", paymentMethod: "cash", payments: [{ date: "2026-06-10", amount: 40, reference: "R-1", notes: "Deposit" }] });
    expect(await refused(pay(first, 60.01))).toMatchObject({ status: 409, message: "The payment is more than the 60.00 EUR still owed" });
    // A payment entered later for an earlier day comes first; the sale shows how it was paid last.
    const second = await pay(first, 60, { date: "2026-06-05" });
    expect(second).toMatchObject({ paidAmount: 100, paymentStatus: "paid", paymentMethod: "cash" });
    expect(paid(second)).toEqual([["2026-06-05", 60, "card"], ["2026-06-10", 40, "cash"]]);
    expect(await refused(pay(second, 1))).toMatchObject({ status: 409, message: "Nothing is owed on this record any more" });

    const [card, cash] = second.payments;
    const corrected = await pay(second, 50, { paymentId: card.id, date: "2026-06-12" });
    expect(corrected).toMatchObject({ paidAmount: 90, paymentStatus: "partial", paymentMethod: "card" });
    expect(await refused(pay(corrected, 61, { paymentId: card.id }))).toMatchObject({ message: "The payment is more than the 60.00 EUR still owed" });
    const removed = await mutate(service, "customerSales.deletePayment", { id: sale.id, expectedVersion: corrected.version, paymentId: cash.id });
    expect(removed).toMatchObject({ paidAmount: 50, paymentStatus: "partial" });
    expect(await refused(mutate(service, "customerSales.deletePayment", { id: sale.id, expectedVersion: removed.version, paymentId: cash.id }))).toMatchObject({ code: "RECORD_NOT_FOUND" });
    // It was read before the last payment: whoever pays has to see that one first.
    expect(await refused(pay(second, 10))).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("change no stock, line or tax, also once the item is no longer sold", async () => {
    const { service, path, pay } = await shop();
    const filter = await mutate(service, "inventory.upsertInventoryItem", { sku: "F-1", name: "Filter", unit: "pcs", currentStock: 10 });
    const kit = await mutate(service, "catalog.upsertCatalogItem", { customName: "Kit", defaultPrice: 50, itemType: "product", unitLabel: "pcs", isMadeInHouse: true, manualTemplate: { templateName: "Kit" } });
    await mutate(service, "productComponents.upsertProductComponent", { productId: kit.id, inventoryItemId: filter.id, quantityRequired: 1 });
    const sale = await mutate(service, "customerSales.upsertCustomerSale", { date: "2026-06-01", paymentMethod: "cash", paymentStatus: "unpaid", items: [{ catalogItemId: kit.id, quantity: 2 }] });
    const db = await inspect(path);
    const moves = () => db.all("SELECT count(*) AS n FROM inventory_stock_movements")[0]!.n;
    const before = moves();
    expect(before).toBeGreaterThan(1);
    await mutate(service, "catalog.upsertCatalogItem", { id: kit.id, expectedVersion: kit.version, customName: "Kit", defaultPrice: 50, itemType: "product", unitLabel: "pcs", isMadeInHouse: true, isActive: false, manualTemplate: { templateName: "Kit" } } as never);
    const settled = await pay(sale, 100);
    expect(settled).toMatchObject({ paymentStatus: "paid", items: sale.items });
    expect(moves()).toBe(before);
  });

  it("stay when the total goes up, which leaves the difference owed, and are not lowered unless that is said", async () => {
    const { sell, edit, items } = await shop();
    const sale = await sell(5);
    const line = sale.items[0].id;
    const raised = await edit(sale, { items: items(6, line) });
    expect(raised).toMatchObject({ amount: 120, paidAmount: 100, paymentStatus: "partial" });
    // Sent back as it was read, with another total: that says nothing new of what was paid.
    expect(await edit(raised, { items: items(7, line), paidAmount: 100, paymentStatus: "partial" })).toMatchObject({ amount: 140, paidAmount: 100 });

    const other = await sell(5);
    const lower = { items: items(4, other.items[0].id) };
    expect(await refused(edit(other, lower))).toMatchObject({ status: 409, message: "100.00 EUR is already paid, which is more than the total of 80.00 EUR. Lower or remove a payment first" });
    const corrected = await edit(other, { ...lower, paymentStatus: "paid" });
    expect(corrected).toMatchObject({ amount: 80, paidAmount: 80, paymentStatus: "paid" });
    expect(paid(corrected)).toEqual([["2026-06-01", 80, "cash"]]);
  });

  it("follow a correction of the sale's date and method, and are lowered from the last one", async () => {
    const { sell, edit, pay } = await shop();
    const moved = await edit(await sell(5), { date: "2026-06-02", paymentMethod: "card" });
    expect(paid(moved)).toEqual([["2026-06-02", 100, "card"]]);
    let sale = await sell(5, { paymentStatus: "partial", paidAmount: 30 });
    sale = await pay(sale, 20);
    sale = await pay(sale, 50, { date: "2026-06-20", paymentMethod: "transfer" });
    const less = await edit(sale, { paidAmount: 40 });
    expect(paid(less)).toEqual([["2026-06-01", 30, "cash"], ["2026-06-10", 10, "card"]]);
    expect(await edit(less, { paymentStatus: "unpaid" })).toMatchObject({ payments: [], paidAmount: 0 });
  });
});

describe("a method sent with a payment of the rest", () => {
  // Regression: the earlier payment took the new method too, and the closure of its day no longer added up.
  it("is that of the rest alone, on a sale and on an expense", async () => {
    const { service, supplier, sell, edit } = await shop();
    const sale = await sell(5, { paymentStatus: "partial", paidAmount: 30 });
    const settled = await edit(sale, { paymentStatus: "paid", paymentMethod: "card" });
    expect(settled.payments).toMatchObject([{ amount: 30, paymentMethod: "cash" }, { amount: 70, paymentMethod: "card" }]);
    expect(settled.paymentMethod).toBe("card");

    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "expense", supplierId: supplier.id, subtotal: 300, orderDate: "2026-06-01", paidAmount: 100, paymentMethod: "cash" });
    const paidOff = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: bill.version, paymentStatus: "paid", paymentMethod: "transfer" });
    expect(paidOff.payments).toMatchObject([{ amount: 100, paymentMethod: "cash" }, { amount: 200, paymentMethod: "transfer" }]);
  });
});

describe("the payments of an order or expense", () => {
  it("are kept the same way, with their reference, and none is added once it is cancelled", async () => {
    const { service, supplier } = await shop();
    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "expense", supplierId: supplier.id, subtotal: 300, orderDate: "2026-06-01" });
    expect(bill).toMatchObject({ payments: [], paymentStatus: "unpaid" });
    const part = await mutate(service, "purchaseOrders.recordPayment", { id: bill.id, expectedVersion: bill.version, date: "2026-06-15", amount: 100, paymentMethod: "transfer", reference: "TR-9" });
    expect(part).toMatchObject({ paidAmount: 100, paymentStatus: "partial", paymentMethod: "transfer", payments: [{ date: "2026-06-15", amount: 100, reference: "TR-9" }] });
    // The rest is paid today; a raised amount is owed.
    const all = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: part.version, paymentStatus: "paid" });
    expect(all.payments).toHaveLength(2);
    expect(await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: all.version, subtotal: 320 })).toMatchObject({ total: 320, paidAmount: 300, paymentStatus: "partial" });

    const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "F-1", name: "Filter", unit: "pcs", currentStock: 0 });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", { kind: "order", supplierId: supplier.id, status: "ordered", items: [{ itemId: item.id, quantityOrdered: 2, unitPrice: 10 }] });
    const cancelled = await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: order.id, expectedVersion: order.version, status: "cancelled" });
    expect(await refused(mutate(service, "purchaseOrders.recordPayment", { id: order.id, expectedVersion: cancelled.version, date: "2026-06-15", amount: 5 }))).toMatchObject({ status: 409 });
    expect(await refused(mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: order.id, expectedVersion: cancelled.version, paymentStatus: "paid" }))).toMatchObject({ status: 409, message: "This order is cancelled, so nothing more is paid for it" });
  });
});

describe("undoing in History", () => {
  it("takes a payment back, or its change or removal, and the sale's sums follow", async () => {
    const { service, sell, pay } = await shop();
    const sale = await sell(5, { paymentStatus: "unpaid" });
    const part = await pay(sale, 40);
    const changed = await pay(part, 70, { paymentId: part.payments[0].id });
    await undo(service, "payment");
    expect(await saleNow(service, sale.id)).toMatchObject({ paidAmount: 40, paymentStatus: "partial" });
    const now = await saleNow(service, sale.id);
    expect(now.version).toBeGreaterThan(changed.version);
    await mutate(service, "customerSales.deletePayment", { id: sale.id, expectedVersion: now.version, paymentId: now.payments[0].id });
    await undo(service, "payment");
    expect(await saleNow(service, sale.id)).toMatchObject({ paidAmount: 40, payments: [{ amount: 40 }] });
    const created = (await call(service, "activity.list")).entries.find((entry: any) => entry.entityType === "payment" && entry.action === "create")!;
    await mutate(service, "activity.reverse", { id: created.id });
    expect(await saleNow(service, sale.id)).toMatchObject({ paidAmount: 0, paymentStatus: "unpaid", payments: [] });
  });

  it("of an earlier edit of the sale leaves the payments recorded since, and is refused where they would be more than the total", async () => {
    const { service, sell, edit, pay, items } = await shop();
    const sale = await sell(5, { paymentStatus: "partial", paidAmount: 30 });
    const noted = await edit(sale, { notes: "Van", paidAmount: 50 });
    const edited = await latestEntry(service, "customer_sale");
    await pay(noted, 20);
    await mutate(service, "activity.reverse", { id: edited.id });
    const now = await saleNow(service, sale.id);
    expect(now.notes).toBeUndefined();
    expect(now).toMatchObject({ paidAmount: 50, paymentStatus: "partial" });
    expect(now.payments.map((one: any) => one.amount).sort()).toEqual([20, 30]);

    const raised = await edit(now, { items: items(10, now.items[0].id) });
    const raise = await latestEntry(service, "customer_sale");
    const settled = await pay(raised, 150);
    expect(await refused(mutate(service, "activity.reverse", { id: raise.id }))).toMatchObject({ status: 409, message: expect.stringContaining("already paid") });
    expect(await saleNow(service, sale.id)).toMatchObject({ version: settled.version, amount: 200, paidAmount: 200 });
  });

  // Regression: the whole earlier payment was written back, over what was corrected or deleted since.
  it("of an edit that moved a payment leaves its later correction or deletion standing", async () => {
    const { service, sell, edit, pay } = await shop();
    const entryOf = async (id: string) => (await call(service, "activity.list")).entries.find((entry: any) => entry.entityId === id && entry.action === "update")!;
    const reverse = async (entry: { id: string }) => mutate(service, "activity.reverse", { id: entry.id });

    const moved = await edit(await sell(5), { date: "2026-06-02" });
    const dateEdit = await entryOf(moved.id);
    await pay(moved, 60, { paymentId: moved.payments[0].id, date: "2026-06-02" });
    await reverse(dateEdit);
    expect(await saleNow(service, moved.id)).toMatchObject({ date: "2026-06-01", paidAmount: 60, paymentStatus: "partial", payments: [{ date: "2026-06-01", amount: 60 }] });

    const byCard = await edit(await sell(5), { paymentMethod: "card" });
    const methodEdit = await entryOf(byCard.id);
    await mutate(service, "customerSales.deletePayment", { id: byCard.id, expectedVersion: byCard.version, paymentId: byCard.payments[0].id });
    await reverse(methodEdit);
    expect(await saleNow(service, byCard.id)).toMatchObject({ payments: [], paidAmount: 0, paymentStatus: "unpaid" });
  });

  // Regression: the total went back under a deleted sale's payments, and the sale could never be restored.
  it("of an edit waits until the deleted record is brought back", async () => {
    const { service, sell, edit, items } = await shop();
    const raised = await edit(await sell(5), { items: items(6), paymentStatus: "paid" });
    const raise = await latestEntry(service, "customer_sale");
    await mutate(service, "customerSales.deleteCustomerSale", { id: raised.id, expectedVersion: raised.version });
    const deletion = await latestEntry(service, "customer_sale");
    expect(await call(service, "activity.reverseAnalyze", { id: raise.id })).toMatchObject({ canReverse: false, blockers: [{ label: "Deletion of this record", count: 1 }] });
    await mutate(service, "activity.reverse", { id: deletion.id });
    expect(await saleNow(service, raised.id)).toMatchObject({ amount: 120, paidAmount: 120 });
    expect(await mutate(service, "activity.reverse", { id: raise.id })).toEqual({ reversed: true });
    expect(await saleNow(service, raised.id)).toMatchObject({ amount: 100, paidAmount: 100, paymentStatus: "paid" });
  });

  it("of a sale's move to another customer counts the sale as it is by then", async () => {
    const { service, sell, edit, items } = await shop();
    const nikos = await saveCustomer(service, "Nikos");
    const sale = await sell(5, { paymentStatus: "unpaid" });
    const moved = await edit(sale, { customerId: nikos.publicId });
    const move = await latestEntry(service, "customer_sale");
    await edit(moved, { customerId: nikos.publicId, items: items(10, moved.items[0].id) });
    await mutate(service, "activity.reverse", { id: move.id });
    const totals = Object.fromEntries((await call(service, "customers.listCustomers")).map((one: any) => [one.fullName, [one.totalPurchases, one.totalVisits]]));
    expect(totals).toEqual({ Eleni: [200, 1], Nikos: [0, 0] });
  });

  it("of a sale takes its payments along, and brings them back with it", async () => {
    const { service, sell, pay } = await shop();
    const sale = await sell(5, { paymentStatus: "partial", paidAmount: 30 });
    const more = await pay(sale, 20);
    await mutate(service, "customerSales.deleteCustomerSale", { id: sale.id, expectedVersion: more.version });
    // The payment's own entry cannot bring it back without its sale.
    const deleted = await latestEntry(service, "customer_sale");
    await mutate(service, "activity.reverse", { id: deleted.id });
    expect(await saleNow(service, sale.id)).toMatchObject({ paidAmount: 50, payments: [{ amount: 30 }, { amount: 20 }] });
  });
});

describe("a day's register closure", () => {
  it("expects the cash and cards that came in that day, whichever day the sale was made", async () => {
    const { service, sell, pay } = await shop();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 0 });
    await sell(5); // 100 in cash on 1 June
    const owed = await sell(5, { paymentStatus: "unpaid" });
    const part = await pay(owed, 40, { date: "2026-06-02", paymentMethod: "card" });
    const rest = await pay(part, 25, { date: "2026-06-02", paymentMethod: "cash" });
    await pay(rest, 35, { date: "2026-06-03", paymentMethod: "transfer" });
    const { suggestions } = await call(service, "registerClosures.listRegisterClosures");
    expect(suggestions).toEqual([
      { date: "2026-06-02", cashSales: 25, cardSales: 40, totalSales: 65 },
      { date: "2026-06-01", cashSales: 100, cardSales: 0, totalSales: 100 },
    ]);
  });
});
