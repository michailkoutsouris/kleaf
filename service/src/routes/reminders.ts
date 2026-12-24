// The dashboard's "Needs attention" list on the business file, computed on
// demand from live records (nothing runs on a timer): low stock, customer
// receivables and supplier bills due soon or overdue, upcoming appointments, due
// recurring expenses and sales, lots expiring with stock left and due CRM follow-ups.
import { and, isNull } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { addDays } from "../../../src/shared/business-dates";
import { isRecurringDue } from "../../../src/shared/recurrence";
import { UPCOMING_APPOINTMENT_STATUSES, type AppointmentStatus } from "../../../src/shared/vocabularies";
import {
  customerSales,
  customers,
  inventoryItems,
  inventoryLots,
  purchaseOrders,
  recurringExpenses,
  recurringSales,
  serviceAppointments,
  inventorySuppliers,
} from "../local/schema";
import { listDueFollowUps } from "./crm";
import { dueDatesBySale } from "./receivables";
import { readSettings } from "../local/business-settings";
import type { LocalDb } from "../local/database";
import type { Link } from "../../../src/shared/links";
import type { AttentionFacts } from "../../../src/shared/vocabularies";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { isLotExpired, isLowStock } from "../local/stock";
import { billBalance, currencyOf, isDueSoon, isOverdue, saleBalance } from "../../../src/shared/balances";

type Severity = "info" | "warning";
/** An item's facts (its record's own name among them, when it has one): the window words its title and detail. */
export type Reminder = AttentionFacts & {
  id: string;
  severity: Severity;
  /** Where it is resolved. */
  link: Link;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const APPOINTMENT_HORIZON_DAYS = 2;
const LOT_EXPIRY_HORIZON_DAYS = 30;

/** What needs attention on the business date `today`: the dashboard's list and the notification center's attention items. */
export async function remindersOn(db: LocalDb, today: string) {
  const daysFromNow = (n: number) => addDays(today, n);

  const [items, sales, orders, appts, recurring, repeatedSales, customerRows, supplierRows, lots, followUps, dueBySale, { currency: businessCurrency }] = await Promise.all([
    db.select().from(inventoryItems).where(and(isNull(inventoryItems.deletedAt))),
    db.select().from(customerSales).where(and(isNull(customerSales.deletedAt))),
    db.select().from(purchaseOrders).where(and(isNull(purchaseOrders.deletedAt))),
    db.select().from(serviceAppointments).where(and(isNull(serviceAppointments.deletedAt))),
    db.select().from(recurringExpenses).where(and(isNull(recurringExpenses.deletedAt))),
    db.select().from(recurringSales).where(isNull(recurringSales.deletedAt)),
    db.select().from(customers).where(and(isNull(customers.deletedAt))),
    db.select({ publicId: inventorySuppliers.publicId, name: inventorySuppliers.name }).from(inventorySuppliers),
    db.select().from(inventoryLots).where(and(isNull(inventoryLots.deletedAt))),
    listDueFollowUps(db, today),
    dueDatesBySale(db),
    readSettings(db),
  ]);

  const customerName = new Map(customerRows.map((c) => [c.publicId, customerDisplayName(c)]));
  const itemName = new Map(items.map((i) => [i.publicId, i.name]));
  // A deleted supplier still names its unpaid bills.
  const supplierName = new Map(supplierRows.map((s) => [s.publicId, s.name]));
  const reminders: Reminder[] = [];

  for (const it of items) {
    if (!isLowStock(it)) continue;
    const min = num(it.minimumStock);
    const stock = num(it.currentStock);
    reminders.push({
      id: `low_stock:${it.publicId}`,
      category: "low_stock",
      severity: stock <= 0 ? "warning" : "info",
      name: it.name,
      entityId: it.publicId,
      meta: { stock, min },
      link: { to: "inventory" },
    });
  }

  // Open customer sales: from a week before their issued invoice's due date, or once 30 days old when it sets none.
  for (const sale of sales) {
    const dueDate = dueBySale.get(sale.publicId);
    const saleDate = sale.saleDate ?? "";
    const overdue = isOverdue(saleDate, today, dueDate);
    if (!overdue && !(dueDate && isDueSoon(dueDate, today))) continue;
    const outstanding = saleBalance(sale, businessCurrency);
    if (outstanding <= 0) continue;
    reminders.push({
      id: `receivable:${sale.publicId}`,
      category: "receivable",
      severity: overdue ? "warning" : "info",
      name: customerName.get(sale.customerId ?? ""),
      entityId: sale.publicId,
      amount: outstanding,
      currency: currencyOf(sale, businessCurrency),
      date: dueDate ?? saleDate,
      meta: { customerId: sale.customerId ?? "", overdue, ...(dueDate ? {} : { noDueDate: true }) },
      link: sale.customerId ? { to: "customer", id: sale.customerId } : { to: "sales" },
    });
  }

  // Unpaid supplier bills and purchase orders: from a week before their due date, or at once without one.
  for (const order of orders) {
    const outstanding = billBalance(order, businessCurrency);
    if (outstanding <= 0 || (order.dueDate && !isDueSoon(order.dueDate, today))) continue;
    const overdue = isOverdue(null, today, order.dueDate);
    reminders.push({
      id: `bill_due:${order.publicId}`,
      category: "bill_due",
      severity: overdue ? "warning" : "info",
      name: supplierName.get(order.supplierId),
      entityId: order.publicId,
      amount: outstanding,
      currency: currencyOf(order, businessCurrency),
      date: order.dueDate ?? order.orderDate ?? undefined,
      ...(order.dueDate ? { meta: { overdue } } : {}),
      link: { to: order.kind === "expense" ? "expenses" : "orders" },
    });
  }

  // Upcoming appointments (today .. +horizon), not cancelled/completed.
  const apptHorizon = daysFromNow(APPOINTMENT_HORIZON_DAYS);
  for (const ap of appts) {
    if (!UPCOMING_APPOINTMENT_STATUSES.includes(ap.status as AppointmentStatus)) continue;
    const start = ap.scheduledStart.slice(0, 10); // a business date and time
    if (start < today || start > apptHorizon) continue;
    reminders.push({
      id: `appointment:${ap.publicId}`,
      category: "appointment",
      severity: "info",
      name: ap.customerName || undefined,
      entityId: ap.publicId,
      date: start,
      meta: { appointmentType: ap.appointmentType },
      link: { to: "appointments" },
    });
  }

  // Recurring expenses due within the horizon (or overdue).
  for (const rec of recurring) {
    if (!isRecurringDue(rec, today)) continue;
    const overdue = rec.nextDueDate < today;
    reminders.push({
      id: `recurring_due:${rec.publicId}`,
      category: "recurring_due",
      severity: overdue ? "warning" : "info",
      name: rec.name,
      entityId: rec.publicId,
      amount: num(rec.amount),
      // A recurring expense is drawn up in the business currency of its day.
      currency: businessCurrency,
      date: rec.nextDueDate,
      meta: { overdue },
      link: { to: "expenses" },
    });
  }

  // Recurring sales whose next sale is due within the horizon (or was due), named by their customer.
  for (const rec of repeatedSales) {
    if (!isRecurringDue(rec, today)) continue;
    const overdue = rec.nextDueDate < today;
    reminders.push({
      id: `recurring_sale:${rec.publicId}`,
      category: "recurring_sale",
      severity: overdue ? "warning" : "info",
      name: customerName.get(rec.customerId),
      entityId: rec.publicId,
      amount: rec.amount,
      currency: rec.currency,
      date: rec.nextDueDate,
      meta: { overdue },
      link: { to: "sales" },
    });
  }

  // Lots with stock left that expired or expire within the horizon; the record is their item.
  const lotHorizon = daysFromNow(LOT_EXPIRY_HORIZON_DAYS);
  for (const lot of lots) {
    if (!lot.expiryDate || num(lot.quantityRemaining) <= 0 || lot.expiryDate > lotHorizon) continue;
    const expired = isLotExpired(lot, today);
    reminders.push({
      id: `expiring_lot:${lot.publicId}`,
      category: "expiring_lot",
      severity: expired ? "warning" : "info",
      name: itemName.get(lot.inventoryItemId),
      entityId: lot.inventoryItemId,
      date: lot.expiryDate,
      meta: { lotNumber: lot.lotNumber, quantity: num(lot.quantityRemaining), expired },
      // The lot's item, with its lot register open.
      link: { to: "lots", id: lot.inventoryItemId },
    });
  }

  // Open leads whose follow-up date is today or earlier.
  for (const lead of followUps) {
    reminders.push({
      id: `follow_up:${lead.id}`,
      category: "follow_up",
      severity: "info",
      name: lead.title,
      entityId: lead.id,
      date: lead.nextFollowUpAt ?? undefined,
      link: { to: "lead", id: lead.id },
    });
  }

  const severityRank = (s: Severity) => (s === "warning" ? 0 : 1);
  reminders.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

  return {
    reminders,
    counts: {
      total: reminders.length,
      warning: reminders.filter((r) => r.severity === "warning").length,
    },
  };
}

const listReminders = defineHandler("reminders.listReminders", ({ db, session }) => remindersOn(db, session.today));

export const reminderHandlers = {
  "reminders.listReminders": listReminders,
} satisfies RpcTable<RpcHandler>;
