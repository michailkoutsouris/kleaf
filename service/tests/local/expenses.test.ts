// Seam 1: the Expenses tab on a fresh business file. An expense is a
// header-only purchase order (no lines, a flat amount, its title in the notes);
// saving or posting one never changes stock.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import type { ChangeSource } from "../../src/routes/types";
import { call, mutate, freshBusinessFile, inspect, versionOf, addLocation } from "./helpers";

/** A business file with a location, a supplier "Utility Co" and an item "Bolt" with 10 in stock. */
async function expensesFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await addLocation(service);
  const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Utility Co" });
  const item = await mutate(service, "inventory.upsertInventoryItem", { sku: "BOLT", name: "Bolt", currentStock: 10 });
  return { ...file, supplier, item };
}

/** The Expenses dialog's save, as `saveBill` sends it. */
const saveExpense = (service: LocalService, fields: Record<string, unknown>, source: ChangeSource = "desktop") =>
  mutate(
    service,
    "purchaseOrders.upsertPurchaseOrder",
    { ...(fields.id ? {} : { kind: "expense" }), status: "draft", shippingCost: 0, discountAmount: 0, ...fields },
    source,
  );

const expensesTab = async (service: LocalService) => (await call(service, "pageData.getExpensesPageData")) as {
  bills: Array<Record<string, unknown>>;
};

describe("expenses", () => {
  it("list, create and edit an expense on the Expenses tab", async () => {
    const { service, supplier } = await expensesFile();

    const created = await saveExpense(service, {
      supplierId: supplier.id,
      orderDate: "2026-11-02",
      subtotal: 120.4,
      notes: "Electricity, October",
    });
    expect(created).toMatchObject({ total: 120.4, items: [] });

    const tab = await expensesTab(service);
    expect(tab).not.toHaveProperty("suppliers");
    expect(tab.bills).toEqual([
      expect.objectContaining({
        id: created.id,
        name: "Electricity, October",
        supplierId: supplier.id,
        amount: 120.4,
        paidAmount: 0,
        status: "unpaid",
        date: "2026-11-02",
        kind: "expense",
      }),
    ]);

    // The dialog's edit: title, date and amount.
    await saveExpense(service, {
      id: created.id,
      expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", created.id),
      supplierId: supplier.id,
      orderDate: "2026-11-03",
      subtotal: 131.75,
      notes: "Electricity, October (corrected)",
    });
    expect((await expensesTab(service)).bills).toEqual([
      expect.objectContaining({
        id: created.id,
        name: "Electricity, October (corrected)",
        amount: 131.75,
        date: "2026-11-03",
      }),
    ]);
  });

  it("create no stock movement when an expense is saved, paid or posted", async () => {
    const { service, path, supplier, item } = await expensesFile();
    const movements = async () => (await inspect(path)).all("SELECT count(*) AS n FROM inventory_stock_movements")[0].n;
    const before = await movements();

    const expense = await saveExpense(service, { supplierId: supplier.id, orderDate: "2026-11-02", subtotal: 50, notes: "Water" });
    await saveExpense(service, { id: expense.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", expense.id), supplierId: supplier.id, orderDate: "2026-11-02", subtotal: 55, notes: "Water" });
    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: expense.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", expense.id), paymentStatus: "paid", paidAmount: 55 });
    await saveExpense(service, { supplierId: supplier.id, orderDate: "2026-11-04", subtotal: 30, notes: "Parts", paymentStatus: "unpaid" });
    const recurring = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      name: "Internet",
      amount: 40,
      cadence: "monthly",
      nextDueDate: "2026-11-05",
      supplierId: supplier.id,
    });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: recurring.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", recurring.id) });

    expect((await expensesTab(service)).bills).toHaveLength(3);
    expect(await movements()).toBe(before);
    expect((await call(service, "inventory.getInventoryItem", { id: item.id })).currentStock).toBe(10);
  });

  it("refuse a stale-version edit of an expense or a recurring expense", async () => {
    const { service, supplier } = await expensesFile();
    const expense = await saveExpense(service, { supplierId: supplier.id, orderDate: "2026-11-02", subtotal: 50, notes: "Water" });
    await saveExpense(service, { id: expense.id, supplierId: supplier.id, subtotal: 60, expectedVersion: expense.version });

    await expect(
      saveExpense(service, { id: expense.id, supplierId: supplier.id, subtotal: 70, expectedVersion: expense.version }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await expensesTab(service)).bills).toEqual([expect.objectContaining({ amount: 60 })]);

    const recurring = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      name: "Internet",
      amount: 40,
      cadence: "monthly",
      nextDueDate: "2026-11-05",
    });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: recurring.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", recurring.id) });
    await expect(
      mutate(service, "recurringExpenses.upsertRecurringExpense", {
        id: recurring.id,
        name: "Internet",
        amount: 45,
        cadence: "monthly",
        nextDueDate: "2026-11-05",
        expectedVersion: recurring.version,
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([
      expect.objectContaining({ amount: 40, nextDueDate: "2026-12-05" }),
    ]);
  });

  it("show expense changes in History with their change source, and undo them", async () => {
    const { service, supplier } = await expensesFile();
    type Entry = { id: string; action: string; entityType: string; entityId: string; changeSource: string; reversible: boolean };
    const history = async () => (await call(service, "activity.list")).entries as Entry[];
    const entry = async (entityId: string, action: string) =>
      (await history()).find((e) => e.entityId === entityId && e.action === action)!;
    const bill = async (id: string) => (await expensesTab(service)).bills.find((b) => b.id === id);

    const expense = await saveExpense(service, { supplierId: supplier.id, orderDate: "2026-11-02", subtotal: 50, notes: "Water" });
    await saveExpense(service, { id: expense.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", expense.id), supplierId: supplier.id, subtotal: 65, notes: "Water" }, "mcp:Clerk");
    const recurring = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      name: "Internet",
      amount: 40,
      cadence: "monthly",
      nextDueDate: "2026-11-05",
    });
    const posted = await mutate(
      service,
      "recurringExpenses.generateRecurringExpenseBill",
      { id: recurring.id, expectedVersion: recurring.version },
      "mcp:Bookkeeper",
    );

    expect(await entry(expense.id, "create")).toMatchObject({ entityType: "purchase_order", changeSource: "desktop", reversible: true });
    expect(await entry(expense.id, "update")).toMatchObject({ entityType: "purchase_order", changeSource: "mcp:Clerk", reversible: true });
    expect(await entry(posted.billId, "create")).toMatchObject({ entityType: "purchase_order", changeSource: "mcp:Bookkeeper", reversible: true });
    expect(await entry(recurring.id, "update")).toMatchObject({ entityType: "recurring_expense", changeSource: "mcp:Bookkeeper", reversible: true });

    // Undo the edit: the amount comes back.
    expect(await mutate(service, "activity.reverse", { id: (await entry(expense.id, "update")).id })).toEqual({ reversed: true });
    expect(await bill(expense.id)).toMatchObject({ amount: 50 });

    // Undo the posting: the expense goes, and the due date moves back.
    expect(await mutate(service, "activity.reverse", { id: (await entry(posted.billId, "create")).id })).toEqual({ reversed: true });
    expect(await mutate(service, "activity.reverse", { id: (await entry(recurring.id, "update")).id })).toEqual({ reversed: true });
    expect(await bill(posted.billId)).toBeUndefined();
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([
      expect.objectContaining({ id: recurring.id, nextDueDate: "2026-11-05" }),
    ]);

    // Undoing is itself in History, under the change source that undid it.
    expect((await history()).filter((e) => e.action === "reverse")).toHaveLength(3);
  });

  it("keep their due date through an edit that leaves it out, and get it back when clearing it is undone", async () => {
    const { service, supplier } = await expensesFile();
    const dueDate = async () => (await expensesTab(service)).bills[0]!.dueDate;
    const expense = await saveExpense(service, { supplierId: supplier.id, orderDate: "2026-11-02", dueDate: "2026-12-02", subtotal: 50, notes: "Water" });
    expect(await dueDate()).toBe("2026-12-02");

    const renamed = await saveExpense(service, { id: expense.id, expectedVersion: expense.version, notes: "Water, November" });
    expect(renamed.dueDate).toBe("2026-12-02");
    await saveExpense(service, { id: expense.id, expectedVersion: renamed.version, dueDate: null });
    expect(await dueDate()).toBeNull();

    const [cleared] = (await call(service, "activity.list")).entries;
    await mutate(service, "activity.reverse", { id: cleared!.id });
    expect(await dueDate()).toBe("2026-12-02");
  });
});
