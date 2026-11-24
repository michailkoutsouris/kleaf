// Derived "needs attention" reminders — computed on demand from live data, no
// cron/materialization. Covers low stock, overdue customer receivables, unpaid
// supplier bills, upcoming appointments, and due recurring expenses.
import { and, eq } from "drizzle-orm";
import {
  customerSales,
  customers,
  inventoryItems,
  purchaseOrders,
  recurringExpenses,
  serviceAppointments,
} from "../db/schema";
import type { RpcHandler } from "./types";

type Severity = "info" | "warning";
interface Reminder {
  id: string;
  category: "low_stock" | "receivable" | "bill_due" | "appointment" | "recurring_due";
  severity: Severity;
  title: string;
  detail: string;
  entityId?: string;
  amount?: number;
  date?: string;
  // Structured extras so the client can localize the detail line.
  meta?: Record<string, number | string | boolean>;
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const daysFromNow = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const RECEIVABLE_OVERDUE_DAYS = 30;
const APPOINTMENT_HORIZON_DAYS = 2;
const RECURRING_HORIZON_DAYS = 7;

const listReminders: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const today = todayIso();

  const [items, sales, orders, appts, recurring, customerRows] = await Promise.all([
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, orgId)),
    db.select().from(serviceAppointments).where(eq(serviceAppointments.organizationId, orgId)),
    db.select().from(recurringExpenses).where(eq(recurringExpenses.organizationId, orgId)),
    db.select().from(customers).where(eq(customers.organizationId, orgId)),
  ]);

  const customerName = new Map(
    customerRows.filter((c) => c.deletedAt == null).map((c) => [c.publicId, c.fullName]),
  );
  const reminders: Reminder[] = [];

  // Low stock: tracked, active, at or below minimum.
  for (const it of items) {
    if (it.deletedAt != null || it.isActive === false || it.trackStock === false) continue;
    const min = num(it.minimumStock);
    if (min <= 0) continue;
    const stock = num(it.currentStock);
    if (stock > min) continue;
    reminders.push({
      id: `low_stock:${it.publicId}`,
      category: "low_stock",
      severity: stock <= 0 ? "warning" : "info",
      title: it.itemName,
      detail: stock <= 0 ? "Out of stock" : `Low stock: ${stock} left (min ${min})`,
      entityId: it.publicId,
      meta: { stock, min },
    });
  }

  // Overdue receivables: unpaid/partial customer sales older than N days.
  const overdueBefore = daysFromNow(-RECEIVABLE_OVERDUE_DAYS);
  for (const sale of sales) {
    if (sale.deletedAt != null) continue;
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
      title: customerName.get(sale.customerPublicId ?? "") ?? "Customer",
      detail: `Owes €${outstanding.toFixed(2)} since ${saleDate}`,
      entityId: sale.publicId,
      amount: outstanding,
      date: saleDate,
    });
  }

  // Unpaid supplier bills.
  for (const order of orders) {
    if (order.deletedAt != null || order.status === "cancelled") continue;
    const status = order.paymentStatus ?? "unpaid";
    if (status === "paid") continue;
    const outstanding = Math.max(0, num(order.totalAmount) - num(order.paidAmount));
    if (outstanding <= 0) continue;
    reminders.push({
      id: `bill_due:${order.publicId}`,
      category: "bill_due",
      severity: "info",
      title: order.publicId,
      detail: `Unpaid bill: €${outstanding.toFixed(2)}`,
      entityId: order.publicId,
      amount: outstanding,
      date: order.orderDate ?? undefined,
    });
  }

  // Upcoming appointments (today .. +horizon), not cancelled/completed.
  const apptHorizon = daysFromNow(APPOINTMENT_HORIZON_DAYS);
  for (const ap of appts) {
    if (ap.deletedAt != null) continue;
    if (ap.status === "cancelled" || ap.status === "completed" || ap.status === "no_show") continue;
    const start = (ap.scheduledStart ?? "").slice(0, 10);
    if (!start || start < today || start > apptHorizon) continue;
    reminders.push({
      id: `appointment:${ap.publicId}`,
      category: "appointment",
      severity: "info",
      title: ap.appointmentType ?? ap.publicId,
      detail: `Appointment ${start === today ? "today" : `on ${start}`}`,
      entityId: ap.publicId,
      date: start,
    });
  }

  // Recurring expenses due within the horizon (or overdue).
  const recurringHorizon = daysFromNow(RECURRING_HORIZON_DAYS);
  for (const rec of recurring) {
    if (rec.deletedAt != null || rec.isActive === false) continue;
    if (rec.nextDueDate > recurringHorizon) continue;
    const overdue = rec.nextDueDate < today;
    reminders.push({
      id: `recurring_due:${rec.publicId}`,
      category: "recurring_due",
      severity: overdue ? "warning" : "info",
      title: rec.name,
      detail: `${overdue ? "Overdue" : "Due"} €${num(rec.amount).toFixed(2)} on ${rec.nextDueDate}`,
      entityId: rec.publicId,
      amount: num(rec.amount),
      date: rec.nextDueDate,
      meta: { overdue },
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
};

export const reminderHandlers: Record<string, RpcHandler> = {
  "reminders.listReminders": listReminders,
};
