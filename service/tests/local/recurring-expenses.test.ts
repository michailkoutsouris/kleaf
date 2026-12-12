// Seam 1: recurring expenses on a fresh business file. A recurring expense keeps
// its amount, cadence and next due date; posting a due one creates its expense
// (a header-only purchase order) and moves the next due date on by the cadence,
// in one write transaction. Nothing posts on its own.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile, versionOf, addLocation } from "./helpers";

const rent = { name: "Office rent", amount: 800, cadence: "monthly", nextDueDate: "2026-12-01" };

describe("recurring expenses", () => {
  it("can be created, edited and deleted", async () => {
    const { service } = await freshBusinessFile();

    const created = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);
    expect(created).toMatchObject({
      id: expect.stringMatching(/^REX-/),
      name: "Office rent",
      supplierId: null,
      amount: 800,
      cadence: "monthly",
      nextDueDate: "2026-12-01",
      isActive: true,
      version: 1,
    });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([created]);

    const edited = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      id: created.id,
      name: "Office and storage rent",
      amount: 912.5,
      cadence: "quarterly",
      nextDueDate: "2027-01-15",
      expectedVersion: 1,
    });
    expect(edited).toMatchObject({
      id: created.id,
      name: "Office and storage rent",
      amount: 912.5,
      cadence: "quarterly",
      nextDueDate: "2027-01-15",
      version: 2,
    });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([edited]);

    expect(await mutate(service, "recurringExpenses.deleteRecurringExpense", { id: created.id })).toEqual({ success: true });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([]);
  });

  it("keep their supplier: the supplier cannot be deleted while one names it", async () => {
    const { service } = await freshBusinessFile();
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Landlord" });
    const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, supplierId: supplier.id });

    await expect(mutate(service, "suppliers.deleteSupplier", { id: supplier.id, cascade: true })).rejects.toMatchObject({
      status: 409,
      code: "DELETE_BLOCKED",
      details: { manual: [{ key: "recurring_expenses", label: "Recurring expense", kind: "manual", count: 1 }] },
    });
    await mutate(service, "recurringExpenses.deleteRecurringExpense", { id: expense.id });
    expect(await mutate(service, "suppliers.deleteSupplier", { id: supplier.id })).toEqual({ success: true });
  });

  it("post a due one: one expense dated on its due date, and the next due date moved on by its cadence", async () => {
    const { service } = await freshBusinessFile();
    const shop = await addLocation(service);
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Landlord" });
    const monthly = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, supplierId: supplier.id });

    const posted = await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: monthly.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", monthly.id) });
    expect(posted).toEqual({ billId: expect.stringMatching(/^POR-/), generatedForDate: "2026-12-01" });
    expect((await call(service, "pageData.getExpensesPageData")).bills).toEqual([
      expect.objectContaining({
        id: posted.billId,
        supplierId: supplier.id,
        amount: 800,
        paidAmount: 0,
        status: "unpaid",
        date: "2026-12-01",
        kind: "expense",
      }),
    ]);
    expect(await call(service, "purchaseOrders.getPurchaseOrder", { id: posted.billId })).toMatchObject({
      notes: "Office rent",
      // Posted at the default location: an expense is mandatory-located like any order.
      locationId: shop.publicId,
      total: 800,
      items: [],
    });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([
      expect.objectContaining({ id: monthly.id, nextDueDate: "2027-01-01", version: 2 }),
    ]);

    // Each cadence moves the date on by its own period.
    for (const [cadence, next] of [["weekly", "2026-12-08"], ["quarterly", "2027-03-01"], ["yearly", "2027-12-01"]]) {
      const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, cadence });
      await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: expense.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", expense.id) });
      const [saved] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === expense.id);
      expect(saved.nextDueDate).toBe(next);
    }

    // Rent due on the 31st falls due at the end of February, not in March.
    const monthEnd = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, nextDueDate: "2027-01-31" });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: monthEnd.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", monthEnd.id) });
    const [advanced] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === monthEnd.id);
    expect(advanced.nextDueDate).toBe("2027-02-28");
  });

  it("post again with the same client mutation id: no second expense, and the due date moves once", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);
    const post = { id: expense.id, expectedVersion: expense.version, clientMutationId: "post-december-rent" };

    const first = await call(service, "recurringExpenses.generateRecurringExpenseBill", post);
    expect(await call(service, "recurringExpenses.generateRecurringExpenseBill", post)).toEqual(first);
    expect((await call(service, "pageData.getExpensesPageData")).bills).toEqual([
      expect.objectContaining({ id: first.billId }),
    ]);
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([
      expect.objectContaining({ nextDueDate: "2027-01-01", version: 2 }),
    ]);
  });

  it("refuse an amount of nothing or less, like a bill's", async () => {
    const { service } = await freshBusinessFile();
    for (const amount of [0, -5])
      await expect(mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, amount })).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
  });

  it("refuse a next due date that is not a calendar date, by validation", async () => {
    const { service } = await freshBusinessFile();
    for (const nextDueDate of ["2026-02-30", "2026-13-01", "next month", "2026-12-01T00:00:00Z", ""]) {
      await expect(
        mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, nextDueDate }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);
    await expect(
      mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, id: expense.id, nextDueDate: "2027-02-29" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([expense]);
  });

  it("post in one transaction: a post whose due-date move is refused creates no expense", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);

    await expect(
      mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: expense.id, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await call(service, "pageData.getExpensesPageData")).bills).toEqual([]);
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([
      expect.objectContaining({ nextDueDate: "2026-12-01", version: 1 }),
    ]);
  });
});
