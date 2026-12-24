// Seam 1: the dashboard's Needs attention list (reminders.listReminders) on a
// fresh business file, through the local service's dispatch (spec story 110).
// One record per category; each leaves the list once it is resolved.
import { describe, expect, it } from "vitest";

import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, changeSettings, versionOf, addLocation } from "./helpers";

/** The business date `days` from today, in the business time zone (UTC here). */
const day = (days: number) => addDays(dateInTimeZone("UTC"), days);

const attention = async (service: LocalService) =>
  ((await call(service, "reminders.listReminders")).reminders as Array<{ category: string; entityId: string }>)
    .map((r) => `${r.category} ${r.entityId}`)
    .sort();

/** A business file on UTC with a location, a lot-tracked item and a customer's service. */
async function attentionFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
  await addLocation(service, "HQ", "warehouse");
  const oil = await mutate(service, "inventory.upsertInventoryItem", { sku: "OIL", name: "Oil 5W30", currentStock: 0, trackingMode: "lot" });
  const lots = (args: Record<string, unknown>) => mutate(service, "inventory.createStockMovement", { itemId: oil.id, ...args });
  return { ...file, oil, lots };
}

describe("Needs attention", () => {
  it("opens purchase orders with lines in the order book", async () => {
    const { service, oil } = await attentionFile();
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Parts supplier" });
    const order = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      items: [{ itemId: oil.id, quantityOrdered: 1, unitPrice: 100 }],
    });
    const { reminders } = await call(service, "reminders.listReminders");
    expect(reminders).toContainEqual(expect.objectContaining({
      category: "bill_due",
      entityId: order.id,
      link: { to: "orders" },
    }));
  });

  it("lists each record needing action once, under its category, and drops it once it is resolved", async () => {
    const { service, oil, lots } = await attentionFile();

    const pads = await mutate(service, "inventory.upsertInventoryItem", { sku: "BP", name: "Brake pads", currentStock: 2, minimumStock: 5 });
    const customer = await mutate(service, "customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GBR" });
    const work = await mutate(service, "catalog.upsertCatalogItem", {
      customName: "Work",
      defaultPrice: 100,
      itemType: "service",
      manualTemplate: { templateName: "Work" },
    });
    const sale = (args: Record<string, unknown>) =>
      mutate(service, "customerSales.upsertCustomerSale", {
        id: "SAL-ATTN0001",
        customerId: customer.publicId,
        date: day(-45),
        paymentMethod: "transfer",
        items: [{ catalogItemId: work.id, quantity: 1, unitPrice: 100 }],
        ...args,
      });
    await sale({ paymentStatus: "unpaid", paidAmount: 0 });
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Power Co" });
    const bill = await mutate(service, "purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id,
      kind: "expense",
      subtotal: 120,
      notes: "Electricity",
    });
    const rent = await mutate(service, "recurringExpenses.upsertRecurringExpense", {
      name: "Office rent",
      amount: 800,
      recurrence: { frequency: "monthly", interval: 1 },
      nextDueDate: day(0),
    });
    const appointment = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "Maria",
      scheduledStart: `${day(1)}T10:00`,
      scheduledEnd: `${day(1)}T11:00`,
      status: "scheduled",
      appointmentType: "service",
    });
    await lots({ movementType: "in", quantity: 4, lots: [{ lotNumber: "L-SOON", quantity: 4, expiryDate: day(10) }] });
    const lead = await mutate(service, "crm.upsertLead", { title: "Fleet contract", nextFollowUpAt: day(0) });

    expect(await attention(service)).toEqual([
      `appointment ${appointment.publicId}`,
      `bill_due ${bill.id}`,
      `expiring_lot ${oil.id}`,
      `follow_up ${lead.id}`,
      `low_stock ${pads.id}`,
      "receivable SAL-ATTN0001",
      `recurring_due ${rent.id}`,
    ]);
    const { reminders } = await call(service, "reminders.listReminders");
    expect(reminders.find((r: any) => r.category === "expiring_lot")).toMatchObject({
      name: "Oil 5W30",
      date: day(10),
      meta: { lotNumber: "L-SOON", quantity: 4 },
    });
    expect(reminders.find((r: any) => r.category === "follow_up")).toMatchObject({ name: "Fleet contract", date: day(0) });
    // Facts, not wording: a bill names its supplier, an appointment carries its type, a sale its customer.
    expect(reminders.find((r: any) => r.category === "bill_due")).toMatchObject({ name: "Power Co", entityId: bill.id });
    expect(reminders.find((r: any) => r.category === "appointment")).toMatchObject({ name: "Maria", meta: { appointmentType: "service" } });
    expect(reminders.find((r: any) => r.category === "receivable")).toMatchObject({ name: "Jane" });
    expect(reminders.every((r: any) => !("title" in r))).toBe(true);
    // Each opens the record where it is resolved: the card and the notification center both follow it.
    // The service sends where, as a link; the window words the label and builds the route.
    expect(Object.fromEntries(reminders.map((r: any) => [r.category, r.link]))).toEqual({
      low_stock: { to: "inventory" },
      receivable: { to: "customer", id: customer.publicId },
      bill_due: { to: "expenses" },
      appointment: { to: "appointments" },
      recurring_due: { to: "expenses" },
      expiring_lot: { to: "lots", id: oil.id },
      follow_up: { to: "lead", id: lead.id },
    });
    expect(reminders.every((r: any) => !("detail" in r))).toBe(true);

    // Resolve each: restock, pay the sale and the bill, post the expense,
    // use up the lot, move the follow-up and complete the appointment.
    await mutate(service, "inventory.createStockMovement", { itemId: pads.id, movementType: "in", quantity: 10 });
    await sale({ paymentStatus: "paid", paidAmount: 100, expectedVersion: await versionOf(service, "customerSales.listCustomerSales", "SAL-ATTN0001") });
    await mutate(service, "purchaseOrders.upsertPurchaseOrder", { id: bill.id, expectedVersion: await versionOf(service, "purchaseOrders.getPurchaseOrder", bill.id), paymentStatus: "paid", paidAmount: 120 });
    const posted = await mutate(service, "recurringExpenses.generateRecurringExpenseBill", { id: rent.id, expectedVersion: await versionOf(service, "recurringExpenses.listRecurringExpenses", rent.id) });
    await lots({ movementType: "out", quantity: 4, lots: [{ lotNumber: "L-SOON", quantity: 4 }] });
    await mutate(service, "crm.upsertLead", { id: lead.id, expectedVersion: await versionOf(service, "crm.listLeads", lead.id), title: "Fleet contract", nextFollowUpAt: day(7) });
    await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: appointment.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.publicId), status: "completed" });

    // Posting the rent made its own unpaid bill, which is due now.
    expect(await attention(service)).toEqual([`bill_due ${posted.billId}`]);
  });

  it("lists a bill from a week before its due date, late only from the day after, and one without a date at once", async () => {
    const { service } = await attentionFile();
    const supplier = await mutate(service, "suppliers.upsertSupplier", { name: "Power Co" });
    const bill = (notes: string, dueDate: string | null, more: Record<string, unknown> = {}) =>
      mutate(service, "purchaseOrders.upsertPurchaseOrder", { supplierId: supplier.id, kind: "expense", subtotal: 50, notes, orderDate: day(-20), dueDate, ...more });
    await bill("In eight days", day(8));
    const soon = await bill("In seven days", day(7));
    const today = await bill("Today", day(0));
    const late = await bill("Yesterday", day(-1));
    const undated = await bill("No date", null);
    await bill("Paid", day(-1), { paymentStatus: "paid" });
    const dropped = await bill("Cancelled", day(-1));
    await mutate(service, "purchaseOrders.updatePurchaseOrderStatus", { id: dropped.id, expectedVersion: dropped.version, status: "cancelled" });

    const { reminders } = await call(service, "reminders.listReminders");
    // A late one leads; one without a due date has the bill's own date, and no word on being late.
    expect(reminders[0]).toMatchObject({ entityId: late.id });
    expect(reminders.map((r: any) => [r.entityId, r.severity, r.date, r.meta]).sort()).toEqual([
      [soon.id, "info", day(7), { overdue: false }],
      [today.id, "info", day(0), { overdue: false }],
      [late.id, "warning", day(-1), { overdue: true }],
      [undated.id, "info", day(-20), undefined],
    ].sort());
  });

  it("leaves out lots with no stock left, lots past the horizon, and follow-ups dated after today", async () => {
    const { service, oil, lots } = await attentionFile();
    await lots({ movementType: "in", quantity: 3, lots: [{ lotNumber: "L-OLD", quantity: 3, expiryDate: day(-5) }] });
    await lots({ movementType: "in", quantity: 2, lots: [{ lotNumber: "L-SOON", quantity: 2, expiryDate: day(3) }] });
    await lots({ movementType: "out", quantity: 5, lots: [{ lotNumber: "L-OLD", quantity: 3 }, { lotNumber: "L-SOON", quantity: 2 }] });
    await lots({ movementType: "in", quantity: 6, lots: [{ lotNumber: "L-NEXT-YEAR", quantity: 6, expiryDate: day(365) }] });
    await mutate(service, "crm.upsertLead", { title: "Tomorrow's call", nextFollowUpAt: day(1) });

    expect(await attention(service)).toEqual([]);

    // An expired lot with stock left is listed, as a warning.
    await lots({ movementType: "in", quantity: 1, lots: [{ lotNumber: "L-EXPIRED", quantity: 1, expiryDate: day(-1) }] });
    const { reminders } = await call(service, "reminders.listReminders");
    expect(reminders).toEqual([
      expect.objectContaining({ category: "expiring_lot", entityId: oil.id, severity: "warning", meta: expect.objectContaining({ lotNumber: "L-EXPIRED", expired: true }) }),
    ]);
  });
});
