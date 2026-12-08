// The dashboard's "Needs attention" list on the business file, computed on
// demand from live records (nothing runs on a timer): low stock, overdue
// customer receivables, unpaid supplier bills, upcoming appointments, due
// recurring expenses, lots expiring with stock left and due CRM follow-ups.
import { and, isNull } from "drizzle-orm";

import { customerDisplayName } from "../../../src/shared/customer-name";
import { addDays } from "../../../src/shared/business-dates";
import { UPCOMING_APPOINTMENT_STATUSES, type AppointmentStatus } from "../../../src/shared/vocabularies";
import {
  customerSales,
  customers,
  inventoryItems,
  inventoryLots,
  purchaseOrders,
  purchaseOrderItems,
  recurringExpenses,
  serviceAppointments,
} from "../local/schema";
import { listDueFollowUps } from "./crm";
import type { LocalDb } from "../local/database";
import type { NotificationAction } from "../local/schema";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { isLowStock } from "../local/stock";

type Severity = "info" | "warning";
export interface Reminder {
  id: string;
  category: "low_stock" | "receivable" | "bill_due" | "appointment" | "recurring_due" | "expiring_lot" | "follow_up";
  severity: Severity;
  title: string;
  detail: string;
  entityId?: string;
  amount?: number;
  date?: string;
  // Structured extras so the client can localize the detail line.
  meta?: Record<string, number | string | boolean>;
  /** Where it is resolved: the label is an English t() key, `to` an in-app route. */
  action: NotificationAction;
}

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const RECEIVABLE_OVERDUE_DAYS = 30;
const APPOINTMENT_HORIZON_DAYS = 2;
const RECURRING_HORIZON_DAYS = 7;
const LOT_EXPIRY_HORIZON_DAYS = 30;
const EXPENSES: NotificationAction = { label: "Open expenses", to: "/operations/suppliers-orders?tab=bills" };

/** What needs attention on the business date `today`: the dashboard's list and the notification center's attention items. */
export async function remindersOn(db: LocalDb, today: string) {
  const daysFromNow = (n: number) => addDays(today, n);

  const [items, sales, orders, appts, recurring, customerRows, lots, followUps, orderLines] = await Promise.all([
    db.select().from(inventoryItems).where(and(isNull(inventoryItems.deletedAt))),
    db.select().from(customerSales).where(and(isNull(customerSales.deletedAt))),
    db.select().from(purchaseOrders).where(and(isNull(purchaseOrders.deletedAt))),
    db.select().from(serviceAppointments).where(and(isNull(serviceAppointments.deletedAt))),
    db.select().from(recurringExpenses).where(and(isNull(recurringExpenses.deletedAt))),
    db.select().from(customers).where(and(isNull(customers.deletedAt))),
    db.select().from(inventoryLots).where(and(isNull(inventoryLots.deletedAt))),
    listDueFollowUps(db, today),
    db.selectDistinct({ orderId: purchaseOrderItems.purchaseOrderId }).from(purchaseOrderItems)
      .where(and(isNull(purchaseOrderItems.deletedAt))),
  ]);

  const customerName = new Map(customerRows.map((c) => [c.publicId, customerDisplayName(c)]));
  const itemName = new Map(items.map((i) => [i.publicId, i.itemName]));
  const reminders: Reminder[] = [];

  // Low stock, but only for items with a reorder point: one at 0 would remind about every unstocked item.
  for (const it of items) {
    const min = num(it.minimumStock);
    if (!isLowStock(it) || min <= 0) continue;
    const stock = num(it.currentStock);
    reminders.push({
      id: `low_stock:${it.publicId}`,
      category: "low_stock",
      severity: stock <= 0 ? "warning" : "info",
      title: it.itemName,
      detail: stock <= 0 ? "Out of stock" : `Low stock: ${stock} left (min ${min})`,
      entityId: it.publicId,
      meta: { stock, min },
      action: { label: "Open inventory", to: "/operations/inventory" },
    });
  }

  // Overdue receivables: unpaid/partial customer sales older than N days.
  const overdueBefore = daysFromNow(-RECEIVABLE_OVERDUE_DAYS);
  for (const sale of sales) {
    const status = sale.paymentStatus ?? "paid";
    if (status === "paid") continue;
    const saleDate = sale.saleDate ?? "";
    if (!saleDate || saleDate > overdueBefore) continue;
    const outstanding = Math.max(0, num(sale.amount) - num(sale.paidAmount));
    if (outstanding <= 0) continue;
    reminders.push({
      id: `receivable:${sale.publicId}`,
      category: "receivable",
      severity: "warning",
      title: customerName.get(sale.customerId ?? "") ?? "Customer",
      detail: `Owes ${outstanding.toFixed(2)} since ${saleDate}`,
      entityId: sale.publicId,
      amount: outstanding,
      date: saleDate,
      meta: { customerId: sale.customerId ?? "" },
      action: sale.customerId
        ? { label: "Open customer", to: `/operations/customers/customer/${sale.customerId}` }
        : { label: "View sales", to: "/operations/sales" },
    });
  }

  // Unpaid supplier bills and purchase orders with payment actions.
  const ordersWithLines = new Set(orderLines.map(({ orderId }) => orderId));
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const status = order.paymentStatus ?? "unpaid";
    if (status === "paid") continue;
    const outstanding = Math.max(0, num(order.totalAmount) - num(order.paidAmount));
    if (outstanding <= 0) continue;
    reminders.push({
      id: `bill_due:${order.publicId}`,
      category: "bill_due",
      severity: "info",
      title: order.publicId,
      detail: `Unpaid bill: ${outstanding.toFixed(2)}`,
      entityId: order.publicId,
      amount: outstanding,
      date: order.orderDate ?? undefined,
      action: ordersWithLines.has(order.publicId)
        ? { label: "Open orders", to: "/operations/suppliers-orders?tab=orders" }
        : EXPENSES,
    });
  }

  // Upcoming appointments (today .. +horizon), not cancelled/completed.
  const apptHorizon = daysFromNow(APPOINTMENT_HORIZON_DAYS);
  for (const ap of appts) {
    if (ap.source === "closure") continue;
    if (!UPCOMING_APPOINTMENT_STATUSES.includes(ap.status as AppointmentStatus)) continue;
    const start = ap.scheduledStart.slice(0, 10); // a business date and time
    if (start < today || start > apptHorizon) continue;
    reminders.push({
      id: `appointment:${ap.publicId}`,
      category: "appointment",
      severity: "info",
      title: ap.customerName || ap.appointmentType,
      detail: `Appointment ${start === today ? "today" : `on ${start}`}`,
      entityId: ap.publicId,
      date: start,
      action: { label: "Open appointments", to: "/operations/appointments" },
    });
  }

  // Recurring expenses due within the horizon (or overdue).
  const recurringHorizon = daysFromNow(RECURRING_HORIZON_DAYS);
  for (const rec of recurring) {
    if (rec.isActive === false) continue;
    if (rec.nextDueDate > recurringHorizon) continue;
    const overdue = rec.nextDueDate < today;
    reminders.push({
      id: `recurring_due:${rec.publicId}`,
      category: "recurring_due",
      severity: overdue ? "warning" : "info",
      title: rec.name,
      detail: `${overdue ? "Overdue" : "Due"} ${num(rec.amount).toFixed(2)} on ${rec.nextDueDate}`,
      entityId: rec.publicId,
      amount: num(rec.amount),
      date: rec.nextDueDate,
      meta: { overdue },
      action: EXPENSES,
    });
  }

  // Lots with stock left that expired or expire within the horizon; the record is their item.
  const lotHorizon = daysFromNow(LOT_EXPIRY_HORIZON_DAYS);
  for (const lot of lots) {
    if (!lot.expiryDate || num(lot.quantityRemaining) <= 0 || lot.expiryDate > lotHorizon) continue;
    const expired = lot.expiryDate < today;
    reminders.push({
      id: `expiring_lot:${lot.publicId}`,
      category: "expiring_lot",
      severity: expired ? "warning" : "info",
      title: itemName.get(lot.inventoryItemId) ?? lot.inventoryItemId,
      detail: `Lot ${lot.lotNumber} (${num(lot.quantityRemaining)}) ${expired ? "expired" : "expires"} on ${lot.expiryDate}`,
      entityId: lot.inventoryItemId,
      date: lot.expiryDate,
      meta: { lotNumber: lot.lotNumber, quantity: num(lot.quantityRemaining), expired },
      // The lot's item, with its lot register open.
      action: { label: "Open lots", to: `/operations/inventory?lots=${lot.inventoryItemId}` },
    });
  }

  // Open leads whose follow-up date is today or earlier.
  for (const lead of followUps) {
    reminders.push({
      id: `follow_up:${lead.id}`,
      category: "follow_up",
      severity: "info",
      title: lead.title,
      detail: `Follow up on ${lead.nextFollowUpAt}`,
      entityId: lead.id,
      date: lead.nextFollowUpAt ?? undefined,
      action: { label: "Open lead", to: `/operations/crm?lead=${lead.id}` },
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

const listReminders = defineHandler(({ db, session }) => remindersOn(db, session.today));

export const reminderHandlers = {
  "reminders.listReminders": listReminders,
} satisfies RpcTable<RpcHandler>;
