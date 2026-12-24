// Seam 1: recurring expenses on a fresh business file. A recurring expense keeps
// its amount, cadence and next due date; posting a due one creates its expense
// (a header-only purchase order) and moves the next due date on by the cadence,
// in one write transaction. Nothing posts on its own.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile, versionOf, addLocation } from "./helpers";

const rent = { name: "Office rent", amount: 800, recurrence: { frequency: "monthly", interval: 1 } as const, nextDueDate: "2026-12-01" };

describe("recurring expenses", () => {
  it("can be created, edited and deleted", async () => {
    const { service } = await freshBusinessFile();

    const created = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);
    expect(created).toMatchObject({
      id: expect.stringMatching(/^REX-/),
      name: "Office rent",
      supplierId: null,
      amount: 800,
      recurrence: { frequency: "monthly", interval: 1 },
      firstDueDate: "2026-12-01",
      postedCount: 0,
      nextDueDate: "2026-12-01",
      isActive: true,
      version: 1,
    });
    expect(await call(service, "recurringExpenses.listRecurringExpenses")).toEqual([created]);

    const edited = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      id: created.id,
      name: "Office and storage rent",
      amount: 912.5,
      recurrence: { frequency: "monthly", interval: 3 },
      nextDueDate: "2027-01-15",
      expectedVersion: 1,
    });
    expect(edited).toMatchObject({
      id: created.id,
      name: "Office and storage rent",
      amount: 912.5,
      recurrence: { frequency: "monthly", interval: 3 },
      firstDueDate: "2027-01-15",
      postedCount: 0,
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
        dueDate: "2026-12-01",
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

    // Each recurrence rule moves the date on by its own period (quarterly = monthly every 3).
    for (const [recurrence, next] of [
      [{ frequency: "weekly", interval: 1 }, "2026-12-08"],
      [{ frequency: "monthly", interval: 3 }, "2027-03-01"],
      [{ frequency: "yearly", interval: 1 }, "2027-12-01"],
    ] as const) {
      const expense = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, recurrence });
      await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: expense.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", expense.id) });
      const [saved] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === expense.id);
      expect(saved.nextDueDate).toBe(next);
    }

    // Rent due on the 31st falls due at the end of February, then returns to March 31 (never slides to the 28th).
    const monthEnd = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, nextDueDate: "2027-01-31" });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: monthEnd.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", monthEnd.id) });
    const [feb] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === monthEnd.id);
    expect(feb.nextDueDate).toBe("2027-02-28");
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: monthEnd.id, expectedVersion: feb.version });
    const [mar] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === monthEnd.id);
    expect(mar.nextDueDate).toBe("2027-03-31");

    // A limited series deactivates once its last occurrence is posted.
    const twice = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      ...rent,
      recurrence: { frequency: "monthly", interval: 1, count: 1 },
    });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: twice.id, expectedVersion: twice.version });
    const [finished] = (await call(service, "recurringExpenses.listRecurringExpenses")).filter((e: any) => e.id === twice.id);
    expect(finished.isActive).toBe(false);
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

  it("post again once an ended one is given a later end, from where they stopped", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const post = async (id: string) =>
      mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", id) });
    const edit = async (id: string, fields: Record<string, unknown>) =>
      mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", id), ...fields });

    const once = await mutate(service, "recurringExpenses.upsertRecurringExpense", { ...rent, recurrence: { ...rent.recurrence, count: 1 } });
    await post(once.id);
    const [ended] = await call(service, "recurringExpenses.listRecurringExpenses");
    expect(ended).toMatchObject({ isActive: false, postedCount: 1, nextDueDate: "2027-01-01" });

    // A name alone leaves it ended; no end at all brings it back.
    expect(await edit(once.id, { name: "Rent", nextDueDate: "2027-01-01", recurrence: ended.recurrence })).toMatchObject({ isActive: false });
    expect(await edit(once.id, { nextDueDate: "2027-01-01" })).toMatchObject({ isActive: true, firstDueDate: "2026-12-01", postedCount: 1 });
    // An end already behind it ends it at once.
    expect(await edit(once.id, { nextDueDate: "2027-01-01", recurrence: { ...rent.recurrence, until: "2026-12-31" } })).toMatchObject({ isActive: false });
  });

  it("give back their dates newest first in History, so no period is posted twice", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const { id } = await mutate(service, "recurringExpenses.upsertRecurringExpense", rent);
    for (const expectedVersion of [1, 2]) await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id, expectedVersion });
    const { entries } = await call(service, "activity.list", { entityId: id });
    const [january, december] = entries.filter((entry: any) => entry.action === "update");
    const undo = (entry: { id: string }) => mutate(service, "activity.reverse", { id: entry.id });

    expect(await undo(december)).toMatchObject({ reversed: false, blockers: [{ label: "Later change to its due dates", count: 1 }] });
    expect(await call(service, "recurringExpenses.getRecurringExpense", { id })).toMatchObject({ postedCount: 2, nextDueDate: "2027-02-01" });
    for (const [entry, nextDueDate] of [[january, "2027-01-01"], [december, "2026-12-01"]] as const) {
      expect(await undo(entry)).toEqual({ reversed: true });
      expect(await call(service, "recurringExpenses.getRecurringExpense", { id })).toMatchObject({ nextDueDate });
    }
  });

  it("keep a month-end day when only their end changes", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const monthEnd = { ...rent, nextDueDate: "2026-01-31" };
    const { id } = await mutate(service, "recurringExpenses.upsertRecurringExpense", monthEnd);
    const version = () => versionOf(service, "recurringExpenses.listRecurringExpenses", id);
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id, expectedVersion: await version() });

    await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      ...rent, id, expectedVersion: await version(), nextDueDate: "2026-02-28", recurrence: { ...rent.recurrence, until: "2026-12-31" },
    });
    await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id, expectedVersion: await version() });
    const [expense] = await call(service, "recurringExpenses.listRecurringExpenses");
    expect(expense).toMatchObject({ firstDueDate: "2026-01-31", postedCount: 2, nextDueDate: "2026-03-31" });
  });
});
