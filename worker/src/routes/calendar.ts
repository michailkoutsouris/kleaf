import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { businessCurrency } from "../lib/businessCurrency";
import {
  bookings,
  calendarEvents,
  calendarSources,
  customers,
  customerSales,
  inventoryItems,
  inventoryStockCounts,
  inventoryStockMovements,
  inventorySuppliers,
  invoices,
  personnel,
  purchaseOrderReceipts,
  purchaseOrders,
  registerClosures,
  rentalAgreements,
  repairOrders,
  sales,
  serviceAppointments,
  vehicles,
  vehicleSalesListings,
} from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources, resolveConditionalWrite } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type CalendarEvent = typeof calendarEvents.$inferSelect;
type CalendarSourceRow = typeof calendarSources.$inferSelect;
type Vehicle = typeof vehicles.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RECURRENCE_INSTANCES = 500;

type CalendarRecurrenceFrequency = "daily" | "weekly" | "monthly" | "yearly";
type CalendarRecurrenceRule = { frequency: CalendarRecurrenceFrequency; interval: number; until?: string; count?: number };
type CalendarSource = { id: string; title: string; color: string; defaultVisible: boolean; route?: string };
type CalendarEventProjection = {
  id: string; calendarId: string; title: string; start: string; end?: string; allDay: boolean;
  editable: boolean; source: "operation" | "custom"; recordId?: string; recordTable?: string;
  sourceRoute?: string; status?: string; description?: string; location?: string; color?: string;
  amount?: number; recurrence?: CalendarRecurrenceRule; recurrenceMasterStart?: string; recurrenceMasterEnd?: string;
  version?: number;
};

const CALENDAR_SOURCES: CalendarSource[] = [
  { id: "accommodation", title: "Accommodation", color: "#10b981", defaultVisible: true, route: "/operations/accommodation" },
  { id: "inventory", title: "Inventory", color: "#f59e0b", defaultVisible: true, route: "/operations/inventory" },
  { id: "products-services", title: "Products & Services", color: "#8b5cf6", defaultVisible: false, route: "/operations/products-services" },
  { id: "customers", title: "Customers", color: "#06b6d4", defaultVisible: false, route: "/operations/customers" },
  { id: "personnel", title: "Working Personnel", color: "#14b8a6", defaultVisible: true, route: "/operations/personnel" },
  { id: "sales", title: "Sales", color: "#f43f5e", defaultVisible: true, route: "/operations/sales" },
  { id: "invoicing", title: "Invoicing", color: "#0ea5e9", defaultVisible: true, route: "/operations/invoicing" },
  { id: "suppliers-orders", title: "Suppliers & Orders", color: "#f97316", defaultVisible: true, route: "/operations/suppliers-orders" },
  { id: "register-closure", title: "Register Closure", color: "#22c55e", defaultVisible: true, route: "/operations/register-closure" },
  { id: "vehicles", title: "Vehicles", color: "#6366f1", defaultVisible: true, route: "/operations/vehicles" },
  { id: "custom", title: "Custom Events", color: "#64748b", defaultVisible: true },
];
const BUILT_IN_CALENDAR_SOURCE_IDS = new Set<string>(CALENDAR_SOURCES.map((s) => s.id));

function toOptionalString(value: unknown) {
  const next = typeof value === "string" ? value.trim() : "";
  return next ? next : undefined;
}
function normalizeDateInput(value: string, fieldLabel: string) {
  const next = value.trim();
  if (!next || Number.isNaN(new Date(next).getTime())) throw new HttpError(400, `${fieldLabel} is invalid`);
  return next;
}
function normalizeColor(value: unknown) {
  const next = toOptionalString(value);
  if (!next) return undefined;
  if (!/^#[0-9A-Fa-f]{6}$/.test(next)) throw new HttpError(400, "Color is invalid");
  return next;
}
function normalizeCalendarTitle(value: unknown) {
  const next = toOptionalString(value);
  if (!next) throw new HttpError(400, "Calendar name is required");
  return next.slice(0, 80);
}
function buildCustomCalendarSource(row: CalendarSourceRow): CalendarSource {
  return { id: row.publicId, title: row.title, color: row.color, defaultVisible: row.defaultVisible ?? true };
}
function normalizeRecurrence(value: CalendarRecurrenceRule | undefined, startAt: string): CalendarRecurrenceRule | undefined {
  if (!value) return undefined;
  const interval = Math.min(365, Math.max(1, Math.floor(Number(value.interval) || 1)));
  const until = toOptionalString(value.until);
  if (until) {
    normalizeDateInput(until, "Repeat end date");
    if (new Date(until).getTime() < new Date(startAt).getTime()) throw new HttpError(400, "Repeat end date must be after start date");
  }
  const count = Number.isFinite(value.count) ? Math.min(MAX_RECURRENCE_INSTANCES, Math.max(1, Math.floor(value.count ?? 1))) : undefined;
  return { frequency: value.frequency, interval, until, count };
}
function dateMs(value: string | null | undefined) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}
function allDayEndMs(start: string, end: string | null | undefined) {
  const startMs = dateMs(start);
  if (startMs === null) return null;
  const endMs = dateMs(end);
  if (endMs !== null && endMs > startMs) return endMs;
  return startMs + DAY_MS;
}
function formatOccurrenceDate(date: Date, allDay: boolean) {
  return allDay ? date.toISOString().slice(0, 10) : date.toISOString();
}
function addMonths(date: Date, months: number) {
  const next = new Date(date);
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, lastDay));
  return next;
}
function addRecurrenceInterval(date: Date, frequency: CalendarRecurrenceFrequency, interval: number) {
  const next = new Date(date);
  if (frequency === "daily") { next.setDate(next.getDate() + interval); return next; }
  if (frequency === "weekly") { next.setDate(next.getDate() + interval * 7); return next; }
  if (frequency === "monthly") return addMonths(next, interval);
  next.setFullYear(next.getFullYear() + interval);
  return next;
}
function occurrenceEndDate(occurrenceStart: Date, startAt: string, endAt: string | null | undefined, allDay: boolean) {
  const startMs = dateMs(startAt) ?? occurrenceStart.getTime();
  const endMs = allDay ? allDayEndMs(startAt, endAt) : dateMs(endAt) ?? startMs + 60 * 60 * 1000;
  const fallbackDuration = allDay ? DAY_MS : 60 * 60 * 1000;
  const duration = Math.max(fallbackDuration, (endMs ?? startMs) - startMs);
  return new Date(occurrenceStart.getTime() + duration);
}
function eventOverlapsRange(event: CalendarEventProjection, from?: string, to?: string) {
  const fromMs = dateMs(from);
  const toMs = dateMs(to);
  if (fromMs === null && toMs === null) return true;
  const startMs = dateMs(event.start);
  if (startMs === null) return false;
  const endMs = event.allDay ? allDayEndMs(event.start, event.end) : dateMs(event.end) ?? startMs + 60 * 60 * 1000;
  if (toMs !== null && startMs >= toMs) return false;
  if (fromMs !== null && endMs !== null && endMs < fromMs) return false;
  return true;
}
function sourceColor(calendarId: string, sources = CALENDAR_SOURCES) {
  return sources.find((source) => source.id === calendarId)?.color ?? "#64748b";
}
function pushEvent(events: CalendarEventProjection[], event: Omit<CalendarEventProjection, "color"> & { color?: string }, calendars = CALENDAR_SOURCES) {
  if (!event.start || Number.isNaN(new Date(event.start).getTime())) return;
  events.push({ ...event, color: event.color ?? sourceColor(event.calendarId, calendars) });
}
function activeRow<T extends { deletedAt: number | null; isActive?: boolean | null }>(row: T) {
  return row.deletedAt == null && row.isActive !== false;
}
function notDeleted<T extends { deletedAt: number | null }>(row: T) {
  return row.deletedAt == null;
}
function moneyDescription(value: number | null | undefined, currency: string | null) {
  if (!Number.isFinite(value)) return undefined;
  return `${currency ?? ""} ${Number(value ?? 0).toFixed(2)}`.trim();
}
function vehicleTitle(vehicle: Vehicle | undefined) {
  if (!vehicle) return "Vehicle";
  return [vehicle.make, vehicle.model, vehicle.licensePlate].filter(Boolean).join(" ");
}
function getRecurrence(row: CalendarEvent): CalendarRecurrenceRule | undefined {
  return (row.recurrence as CalendarRecurrenceRule | null) ?? undefined;
}
function buildCustomEvent(row: CalendarEvent, calendars = CALENDAR_SOURCES, occurrence?: { start: Date; end: Date }): CalendarEventProjection {
  const recurrence = getRecurrence(row);
  const calendarId = row.calendarId || "custom";
  const allDay = Boolean(row.allDay);
  const start = occurrence ? formatOccurrenceDate(occurrence.start, allDay) : row.startAt;
  const end = occurrence ? formatOccurrenceDate(occurrence.end, allDay) : row.endAt ?? undefined;
  const instanceSuffix = occurrence ? `:${occurrence.start.toISOString()}` : "";
  return {
    id: `custom:${row.publicId}${instanceSuffix}`,
    calendarId, title: row.title, start, end, allDay,
    editable: !recurrence, source: "custom", recordId: row.publicId, recordTable: "calendarEvents",
    description: row.description ?? undefined, location: row.location ?? undefined,
    color: row.color ?? sourceColor(calendarId, calendars),
    recurrence, recurrenceMasterStart: recurrence ? row.startAt : undefined,
    recurrenceMasterEnd: recurrence ? row.endAt ?? undefined : undefined,
    version: row.version,
  };
}
function buildCustomEventInstances(row: CalendarEvent, calendars = CALENDAR_SOURCES, from?: string, to?: string) {
  const recurrence = getRecurrence(row);
  if (!recurrence) return [buildCustomEvent(row, calendars)];
  const startDate = new Date(row.startAt);
  if (Number.isNaN(startDate.getTime())) return [];
  const events: CalendarEventProjection[] = [];
  const toMs = dateMs(to);
  const untilMs = dateMs(recurrence.until);
  const interval = Math.min(365, Math.max(1, Math.floor(Number(recurrence.interval) || 1)));
  const maxOccurrences = Math.min(MAX_RECURRENCE_INSTANCES, Math.max(1, Math.floor(recurrence.count ?? MAX_RECURRENCE_INSTANCES)));
  let occurrenceStart = startDate;
  for (let i = 0; i < maxOccurrences; i += 1) {
    if (untilMs !== null && occurrenceStart.getTime() > untilMs) break;
    if (toMs !== null && occurrenceStart.getTime() >= toMs) break;
    const occurrenceEnd = occurrenceEndDate(occurrenceStart, row.startAt, row.endAt, Boolean(row.allDay));
    const event = buildCustomEvent(row, calendars, { start: occurrenceStart, end: occurrenceEnd });
    if (eventOverlapsRange(event, from, to)) events.push(event);
    const nextStart = addRecurrenceInterval(occurrenceStart, recurrence.frequency, interval);
    if (nextStart.getTime() <= occurrenceStart.getTime()) break;
    occurrenceStart = nextStart;
  }
  return events;
}

async function getEvent(db: Db, orgId: string, pid: string): Promise<CalendarEvent | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(calendarEvents)
    .where(eq(calendarEvents.organizationId, orgId));
  return rows.find((r) => r.publicId === norm) ?? null;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function checkPid(db: Db, table: any, orgId: string, c: string) {
  const rows = await db.select({ publicId: table.publicId }).from(table).where(eq(table.organizationId, orgId));
  return rows.some((r: { publicId?: string }) => r.publicId === c);
}

const listCalendarPageData: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = <T>(table: any): Promise<T[]> =>
    db.select().from(table).where(eq(table.organizationId, orgId)) as unknown as Promise<T[]>;

  const [
    bookingRows, customerSaleRows, dailySaleRows, registerClosureRows, purchaseOrderRows, receiptRows,
    invoiceRows, personnelRows, inventoryItemRows, movementRows, stockCountRows, vehicleRows,
    repairOrderRows, appointmentRows, listingRows, rentalRows, customerRows, supplierRows,
    customCalendarRows, customEventRows,
  ] = await Promise.all([
    w<typeof bookings.$inferSelect>(bookings),
    w<typeof customerSales.$inferSelect>(customerSales),
    w<typeof sales.$inferSelect>(sales),
    w<typeof registerClosures.$inferSelect>(registerClosures),
    w<typeof purchaseOrders.$inferSelect>(purchaseOrders),
    w<typeof purchaseOrderReceipts.$inferSelect>(purchaseOrderReceipts),
    w<typeof invoices.$inferSelect>(invoices),
    w<typeof personnel.$inferSelect>(personnel),
    w<typeof inventoryItems.$inferSelect>(inventoryItems),
    w<typeof inventoryStockMovements.$inferSelect>(inventoryStockMovements),
    w<typeof inventoryStockCounts.$inferSelect>(inventoryStockCounts),
    w<typeof vehicles.$inferSelect>(vehicles),
    w<typeof repairOrders.$inferSelect>(repairOrders),
    w<typeof serviceAppointments.$inferSelect>(serviceAppointments),
    w<typeof vehicleSalesListings.$inferSelect>(vehicleSalesListings),
    w<typeof rentalAgreements.$inferSelect>(rentalAgreements),
    w<typeof customers.$inferSelect>(customers),
    w<typeof inventorySuppliers.$inferSelect>(inventorySuppliers),
    w<typeof calendarSources.$inferSelect>(calendarSources),
    w<typeof calendarEvents.$inferSelect>(calendarEvents),
  ]);

  const calendars = [...CALENDAR_SOURCES, ...customCalendarRows.filter(activeRow).map(buildCustomCalendarSource)];
  const from = args.from as string | undefined;
  const to = args.to as string | undefined;

  const customerByPublicId = new Map(customerRows.filter(activeRow).map((c) => [c.publicId, c] as const));
  const vehicleByPublicId = new Map(vehicleRows.filter(activeRow).map((v) => [v.publicId, v] as const));
  const supplierByPublicId = new Map(supplierRows.filter(activeRow).map((s) => [s.publicId, s] as const));
  const itemByPublicId = new Map(inventoryItemRows.filter(activeRow).map((i) => [i.publicId, i] as const));
  const orderByPublicId = new Map(purchaseOrderRows.filter(notDeleted).map((o) => [o.publicId, o] as const));
  const invTotal = (inv: typeof invoices.$inferSelect) => Number((inv.totals as { total?: number } | null)?.total ?? 0);
  const currency = await businessCurrency(db, orgId);

  const events: CalendarEventProjection[] = [];

  for (const booking of bookingRows.filter(activeRow)) {
    const title = ["Booking", booking.guestName || booking.listingName].filter(Boolean).join(": ");
    pushEvent(events, {
      id: `booking:${booking.publicId}`, calendarId: "accommodation", title,
      start: booking.checkInDate ?? "", end: booking.checkOutDate ?? undefined, allDay: true, editable: false,
      source: "operation", recordId: booking.publicId, recordTable: "bookings", sourceRoute: "/operations/accommodation",
      status: booking.bookingStatus ?? undefined, description: booking.propertyName ?? booking.platformConfirmationCode ?? undefined, amount: booking.totalPrice ?? undefined,
    });
  }
  for (const sale of customerSaleRows.filter(notDeleted)) {
    const customer = sale.customerPublicId ? customerByPublicId.get(sale.customerPublicId) : undefined;
    pushEvent(events, {
      id: `customer-sale:${sale.publicId}`, calendarId: "sales",
      title: ["Sale", customer?.fullName || sale.publicId].join(": "), start: sale.saleDate ?? "", allDay: true,
      editable: false, source: "operation", recordId: sale.publicId, recordTable: "customerSales",
      sourceRoute: "/operations/sales", description: moneyDescription(sale.amount, currency), amount: sale.amount ?? undefined,
    });
  }
  for (const sale of dailySaleRows.filter(notDeleted)) {
    pushEvent(events, {
      id: `daily-sale:${sale.id}`, calendarId: "sales", title: "Daily sales", start: sale.date ?? "", allDay: true,
      editable: false, source: "operation", recordTable: "sales", sourceRoute: "/operations/sales",
      description: moneyDescription(sale.totalAmount, currency), amount: sale.totalAmount ?? undefined,
    });
  }
  for (const closure of registerClosureRows.filter(notDeleted)) {
    pushEvent(events, {
      id: `register-closure:${closure.publicId}`, calendarId: "register-closure", title: "Register closure",
      start: closure.date, allDay: true, editable: false, source: "operation", recordId: closure.publicId,
      recordTable: "registerClosures", sourceRoute: "/operations/register-closure",
      description: moneyDescription(closure.totalSales, currency), amount: closure.totalSales ?? undefined,
    });
  }
  for (const order of purchaseOrderRows.filter(notDeleted)) {
    const supplier = order.supplierId ? supplierByPublicId.get(order.supplierId) : undefined;
    const orderTitle = ["Purchase order", order.publicId, supplier?.companyName].filter(Boolean).join(" · ");
    pushEvent(events, { id: `purchase-order:${order.publicId}:order`, calendarId: "suppliers-orders", title: orderTitle, start: order.orderDate ?? "", allDay: true, editable: false, source: "operation", recordId: order.publicId, recordTable: "purchaseOrders", sourceRoute: "/operations/suppliers-orders?tab=orders", status: order.status ?? undefined, amount: order.totalAmount ?? undefined });
    pushEvent(events, { id: `purchase-order:${order.publicId}:expected`, calendarId: "suppliers-orders", title: `Expected delivery · ${order.publicId}`, start: order.expectedDeliveryDate ?? "", allDay: true, editable: false, source: "operation", recordId: order.publicId, recordTable: "purchaseOrders", sourceRoute: "/operations/suppliers-orders?tab=orders", status: order.status ?? undefined });
    pushEvent(events, { id: `purchase-order:${order.publicId}:received`, calendarId: "suppliers-orders", title: `Received · ${order.publicId}`, start: order.receivedDate ?? "", allDay: true, editable: false, source: "operation", recordId: order.publicId, recordTable: "purchaseOrders", sourceRoute: "/operations/suppliers-orders?tab=orders", status: order.status ?? undefined });
  }
  for (const receipt of receiptRows.filter(notDeleted)) {
    const order = receipt.purchaseOrderId ? orderByPublicId.get(receipt.purchaseOrderId) : undefined;
    pushEvent(events, { id: `purchase-order-receipt:${receipt.publicId}`, calendarId: "suppliers-orders", title: `Receipt · ${order?.publicId ?? receipt.publicId}`, start: receipt.receiptDate ?? "", allDay: true, editable: false, source: "operation", recordId: receipt.publicId, recordTable: "purchaseOrderReceipts", sourceRoute: "/operations/suppliers-orders?tab=orders", status: receipt.status ?? undefined });
  }
  for (const invoice of invoiceRows.filter(notDeleted)) {
    pushEvent(events, { id: `invoice:${invoice.publicId}:issue`, calendarId: "invoicing", title: `Invoice issued · ${invoice.publicId}`, start: invoice.issueDate, allDay: true, editable: false, source: "operation", recordId: invoice.publicId, recordTable: "invoices", sourceRoute: `/operations/invoicing?invoice=${invoice.publicId}`, description: moneyDescription(invTotal(invoice), invoice.currency), amount: invTotal(invoice) });
    pushEvent(events, { id: `invoice:${invoice.publicId}:due`, calendarId: "invoicing", title: `Invoice due · ${invoice.publicId}`, start: invoice.dueDate ?? "", allDay: true, editable: false, source: "operation", recordId: invoice.publicId, recordTable: "invoices", sourceRoute: `/operations/invoicing?invoice=${invoice.publicId}`, description: moneyDescription(invTotal(invoice), invoice.currency), amount: invTotal(invoice) });
  }
  for (const person of personnelRows.filter(activeRow)) {
    const desc = person.department ?? person.officialTitleLabelEn ?? undefined;
    pushEvent(events, { id: `personnel:${person.publicId}:start`, calendarId: "personnel", title: `Starts · ${person.fullName}`, start: person.startDate ?? "", allDay: true, editable: false, source: "operation", recordId: person.publicId, recordTable: "personnel", sourceRoute: "/operations/personnel", status: person.employmentStatus ?? undefined, description: desc });
    pushEvent(events, { id: `personnel:${person.publicId}:end`, calendarId: "personnel", title: `Ends · ${person.fullName}`, start: person.endDate ?? "", allDay: true, editable: false, source: "operation", recordId: person.publicId, recordTable: "personnel", sourceRoute: "/operations/personnel", status: person.employmentStatus ?? undefined, description: desc });
  }
  for (const movement of movementRows.filter(notDeleted)) {
    const item = movement.inventoryItemId ? itemByPublicId.get(movement.inventoryItemId) : undefined;
    pushEvent(events, { id: `inventory-movement:${movement.publicId}:expiry`, calendarId: "inventory", title: `Batch expires · ${item?.itemName ?? movement.publicId}`, start: movement.expiryDate ?? "", allDay: true, editable: false, source: "operation", recordId: movement.publicId, recordTable: "inventoryStockMovements", sourceRoute: "/operations/inventory", status: movement.movementType ?? undefined, description: movement.batchNumber ?? undefined });
  }
  for (const count of stockCountRows.filter(notDeleted)) {
    const scheduledAt = count.scheduledAt ? new Date(count.scheduledAt).toISOString() : "";
    const completedAt = count.completedAt ? new Date(count.completedAt).toISOString() : "";
    pushEvent(events, { id: `inventory-stock-count:${count.id}:scheduled`, calendarId: "inventory", title: `Stock count scheduled · ${count.countNumber ?? count.id}`, start: scheduledAt, allDay: false, editable: false, source: "operation", recordTable: "inventoryStockCounts", sourceRoute: "/operations/inventory", status: count.status ?? undefined });
    pushEvent(events, { id: `inventory-stock-count:${count.id}:completed`, calendarId: "inventory", title: `Stock count completed · ${count.countNumber ?? count.id}`, start: completedAt, allDay: false, editable: false, source: "operation", recordTable: "inventoryStockCounts", sourceRoute: "/operations/inventory", status: count.status ?? undefined });
  }
  for (const vehicle of vehicleRows.filter(activeRow)) {
    const title = vehicleTitle(vehicle);
    const route = `/operations/vehicles/vehicle/${vehicle.publicId}`;
    pushEvent(events, { id: `vehicle:${vehicle.publicId}:service-due`, calendarId: "vehicles", title: `Service due · ${title}`, start: vehicle.nextServiceDueDate ?? "", allDay: true, editable: false, source: "operation", recordId: vehicle.publicId, recordTable: "vehicles", sourceRoute: route });
    pushEvent(events, { id: `vehicle:${vehicle.publicId}:mot-due`, calendarId: "vehicles", title: `MOT due · ${title}`, start: vehicle.motDueDate ?? "", allDay: true, editable: false, source: "operation", recordId: vehicle.publicId, recordTable: "vehicles", sourceRoute: route });
    pushEvent(events, { id: `vehicle:${vehicle.publicId}:insurance-expiry`, calendarId: "vehicles", title: `Insurance expires · ${title}`, start: vehicle.insuranceExpiryDate ?? "", allDay: true, editable: false, source: "operation", recordId: vehicle.publicId, recordTable: "vehicles", sourceRoute: route });
  }
  for (const appointment of appointmentRows.filter(activeRow)) {
    const vehicle = appointment.vehiclePublicId ? vehicleByPublicId.get(appointment.vehiclePublicId) : undefined;
    pushEvent(events, { id: `service-appointment:${appointment.publicId}`, calendarId: "vehicles", title: `Appointment · ${vehicleTitle(vehicle)}`, start: appointment.scheduledStart, end: appointment.scheduledEnd ?? undefined, allDay: false, editable: false, source: "operation", recordId: appointment.publicId, recordTable: "serviceAppointments", sourceRoute: "/operations/vehicles?tab=appointments", status: appointment.status ?? undefined, location: appointment.bayLabel ?? undefined, description: appointment.notes ?? undefined });
  }
  for (const rental of rentalRows.filter(activeRow)) {
    const vehicle = rental.vehiclePublicId ? vehicleByPublicId.get(rental.vehiclePublicId) : undefined;
    pushEvent(events, { id: `rental-agreement:${rental.publicId}`, calendarId: "vehicles", title: `Rental · ${vehicleTitle(vehicle)}`, start: rental.pickupAt, end: rental.actualReturnAt ?? rental.expectedReturnAt, allDay: false, editable: false, source: "operation", recordId: rental.publicId, recordTable: "rentalAgreements", sourceRoute: "/operations/vehicles?tab=invoicing", status: rental.agreementStatus ?? undefined, location: rental.pickupLocation ?? undefined, amount: rental.totalAmount ?? undefined });
  }
  for (const repairOrder of repairOrderRows.filter(activeRow)) {
    const vehicle = repairOrder.vehiclePublicId ? vehicleByPublicId.get(repairOrder.vehiclePublicId) : undefined;
    pushEvent(events, { id: `repair-order:${repairOrder.publicId}:opened`, calendarId: "vehicles", title: `Repair opened · ${vehicleTitle(vehicle)}`, start: repairOrder.openedAt ?? "", allDay: true, editable: false, source: "operation", recordId: repairOrder.publicId, recordTable: "repairOrders", sourceRoute: "/operations/vehicles?tab=repair-orders", status: repairOrder.status ?? undefined, description: repairOrder.complaint ?? undefined, amount: repairOrder.totalAmount ?? undefined });
    pushEvent(events, { id: `repair-order:${repairOrder.publicId}:closed`, calendarId: "vehicles", title: `Repair closed · ${vehicleTitle(vehicle)}`, start: repairOrder.closedAt ?? "", allDay: true, editable: false, source: "operation", recordId: repairOrder.publicId, recordTable: "repairOrders", sourceRoute: "/operations/vehicles?tab=repair-orders", status: repairOrder.status ?? undefined, amount: repairOrder.totalAmount ?? undefined });
  }
  for (const listing of listingRows.filter(activeRow)) {
    const vehicle = listing.vehiclePublicId ? vehicleByPublicId.get(listing.vehiclePublicId) : undefined;
    const title = vehicleTitle(vehicle);
    pushEvent(events, { id: `vehicle-listing:${listing.publicId}:acquisition`, calendarId: "vehicles", title: `Acquired · ${title}`, start: listing.acquisitionDate ?? "", allDay: true, editable: false, source: "operation", recordId: listing.publicId, recordTable: "vehicleSalesListings", sourceRoute: "/operations/vehicles?tab=invoicing", status: listing.listingStatus ?? undefined, amount: listing.acquisitionCost ?? undefined });
    pushEvent(events, { id: `vehicle-listing:${listing.publicId}:listed`, calendarId: "vehicles", title: `Listed · ${title}`, start: listing.listedAt ?? "", allDay: true, editable: false, source: "operation", recordId: listing.publicId, recordTable: "vehicleSalesListings", sourceRoute: "/operations/vehicles?tab=invoicing", status: listing.listingStatus ?? undefined, amount: listing.askingPrice ?? undefined });
    pushEvent(events, { id: `vehicle-listing:${listing.publicId}:sold`, calendarId: "vehicles", title: `Sold · ${title}`, start: listing.soldAt ?? "", allDay: true, editable: false, source: "operation", recordId: listing.publicId, recordTable: "vehicleSalesListings", sourceRoute: "/operations/vehicles?tab=invoicing", status: listing.listingStatus ?? undefined, amount: listing.soldPrice ?? undefined });
  }
  for (const customer of customerRows.filter(activeRow)) {
    const route = `/operations/customers/customer/${customer.publicId}`;
    pushEvent(events, { id: `customer:${customer.publicId}:since`, calendarId: "customers", title: `Customer since · ${customer.fullName}`, start: customer.customerSince ?? "", allDay: true, editable: false, source: "operation", recordId: customer.publicId, recordTable: "customers", sourceRoute: route, status: customer.customerSegment ?? undefined });
    pushEvent(events, { id: `customer:${customer.publicId}:last-purchase`, calendarId: "customers", title: `Last purchase · ${customer.fullName}`, start: customer.lastPurchaseDate ?? "", allDay: true, editable: false, source: "operation", recordId: customer.publicId, recordTable: "customers", sourceRoute: route, status: customer.customerSegment ?? undefined, amount: customer.totalPurchases ?? undefined });
  }
  for (const customEvent of customEventRows.filter(activeRow)) {
    events.push(...buildCustomEventInstances(customEvent, calendars, from, to));
  }

  const rangedEvents = events
    .filter((event) => eventOverlapsRange(event, from, to))
    .sort((l, r) => l.start.localeCompare(r.start));
  const now = Date.now();
  const upcomingEvents = rangedEvents.filter((event) => { const s = dateMs(event.start); return s !== null && s >= now; }).length;
  return {
    calendars, events: rangedEvents,
    metrics: {
      totalEvents: rangedEvents.length,
      customEvents: rangedEvents.filter((e) => e.source === "custom").length,
      operationEvents: rangedEvents.filter((e) => e.source === "operation").length,
      upcomingEvents,
    },
  };
};

const upsertCalendarEvent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const title = String(args.title ?? "").trim();
  if (!title) throw new HttpError(400, "Title is required");
  const startAt = normalizeDateInput(String(args.startAt ?? ""), "Start date");
  const endAt = args.endAt ? normalizeDateInput(String(args.endAt), "End date") : undefined;
  if (endAt && new Date(endAt).getTime() < new Date(startAt).getTime()) throw new HttpError(400, "End date must be after start date");
  const recurrence = normalizeRecurrence(args.recurrence as CalendarRecurrenceRule | undefined, startAt);

  const newCalendarTitle = toOptionalString(args.newCalendarTitle);
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool, organizationId: orgId, operationName: "calendar.upsertCalendarEvent",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      await lockMutationResources(tx, [{
        table: "calendar_events",
        publicId: args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId),
      }]);
      const existing = args.id ? await getEvent(tx, orgId, String(args.id)) : null;
      if (existing?.deletedAt != null) throw new HttpError(409, "Calendar event was deleted");
      const now = Date.now();
      let createdCalendar: CalendarSourceRow | null = null;
      let calendarId = toOptionalString(args.calendarId) ?? existing?.calendarId ?? "custom";
      if (newCalendarTitle) {
        const publicId = await allocatePublicId("calendarSources", (candidate) => checkPid(tx, calendarSources, orgId, candidate));
        const rows = await tx.insert(calendarSources).values({
          organizationId: orgId, publicId, title: normalizeCalendarTitle(newCalendarTitle),
          color: normalizeColor(args.newCalendarColor) ?? normalizeColor(args.color) ?? "#64748b",
          defaultVisible: true, isActive: true, createdByUserId: userId, createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ? `${args.syncId}:calendar-source` : undefined }),
        }).returning();
        createdCalendar = rows[0] ?? null;
        calendarId = publicId;
      } else if (!BUILT_IN_CALENDAR_SOURCE_IDS.has(calendarId)) {
        const norm = safeNormalizePublicId(calendarId);
        const custom = norm ? (await tx.select().from(calendarSources).where(and(eq(calendarSources.organizationId, orgId), eq(calendarSources.publicId, norm))).limit(1))[0] : undefined;
        if (!custom || !activeRow(custom)) throw new HttpError(404, "Calendar not found");
      }
      const payload = {
        calendarId, title, description: toOptionalString(args.description), location: toOptionalString(args.location),
        startAt, endAt, allDay: Boolean(args.allDay), color: normalizeColor(args.color), notes: toOptionalString(args.notes),
        recurrence: recurrence ?? null, isActive: true as const,
      };
      let saved: CalendarEvent;
      if (existing) {
        const updated = await tx.update(calendarEvents).set({
          ...payload, version: atomicVersionIncrement(calendarEvents.version), updatedAt: now, updatedByUserId: userId,
        }).where(and(
          eq(calendarEvents.organizationId, orgId), eq(calendarEvents.publicId, existing.publicId), isNull(calendarEvents.deletedAt),
          ...(expectedVersion == null ? [] : [eq(calendarEvents.version, expectedVersion)]),
        )).returning();
        saved = expectedVersion == null ? updated[0]! : await resolveConditionalWrite({
          updated, expectedVersion, loadCurrent: () => getEvent(tx, orgId, existing.publicId),
          safeCurrent: (row) => ({ id: row.publicId, title: row.title, startAt: row.startAt, endAt: row.endAt, version: row.version, deletedAt: row.deletedAt }),
        });
      } else {
        const publicId = args.id ? normalizePublicId(String(args.id)) : await allocatePublicId("calendarEvents", (candidate) => checkPid(tx, calendarEvents, orgId, candidate));
        saved = (await tx.insert(calendarEvents).values({
          organizationId: orgId, publicId, createdByUserId: userId, createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }), ...payload,
        }).returning())[0]!;
      }
      await logEntityActivity({ db: tx, session, args }, existing
        ? { action: "update", entityType: "calendar_event", before: existing, after: saved }
        : { action: "create", entityType: "calendar_event", before: null, after: saved });
      const resultCalendars = createdCalendar ? [...CALENDAR_SOURCES, buildCustomCalendarSource(createdCalendar)] : CALENDAR_SOURCES;
      return {
        result: buildCustomEvent(saved, resultCalendars),
        entityKinds: createdCalendar ? ["calendarEvents", "calendarSources"] : ["calendarEvents"],
        touchedSyncIds: [String(saved.syncId ?? saved.publicId), ...(createdCalendar ? [String(createdCalendar.syncId ?? createdCalendar.publicId)] : [])],
      };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteCalendarEvent: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation({
      pool: activePool, organizationId: orgId, operationName: "calendar.deleteCalendarEvent",
      clientMutationId: String(args.clientMutationId ?? ""), request: args,
      expectedVersion: args.expectedVersion, deviceId: args.deviceId, actorUserId: userId,
      policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
    }, async ({ tx, expectedVersion }) => {
      const publicId = normalizePublicId(String(args.id));
      await lockMutationResources(tx, [{ table: "calendar_events", publicId }]);
      const existing = await getEvent(tx, orgId, publicId);
      if (!existing) throw new HttpError(404, "Calendar event not found");
      if (existing.deletedAt != null) {
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: [],
            expectedVersion,
            loadCurrent: () => getEvent(tx, orgId, publicId),
            safeCurrent: (row) => ({
              id: row.publicId,
              title: row.title,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
        }
        throw new HttpError(404, "Calendar event not found");
      }
      const now = Date.now();
      const updated = await tx.update(calendarEvents).set({
        isActive: false, deletedAt: now, deletedByUserId: userId,
        version: atomicVersionIncrement(calendarEvents.version), updatedAt: now, updatedByUserId: userId,
      }).where(and(
        eq(calendarEvents.organizationId, orgId), eq(calendarEvents.publicId, publicId), isNull(calendarEvents.deletedAt),
        ...(expectedVersion == null ? [] : [eq(calendarEvents.version, expectedVersion)]),
      )).returning();
      if (expectedVersion != null) await resolveConditionalWrite({
        updated, expectedVersion, loadCurrent: () => getEvent(tx, orgId, publicId),
        safeCurrent: (row) => ({ id: row.publicId, title: row.title, version: row.version, deletedAt: row.deletedAt }),
      });
      await logEntityActivity({ db: tx, session, args }, { action: "delete", entityType: "calendar_event", before: existing, after: null });
      return { result: { id: publicId }, entityKinds: ["calendarEvents"], touchedSyncIds: [String(existing.syncId ?? publicId)] };
    });
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const calendarHandlers: Record<string, RpcHandler> = {
  "calendar.listCalendarPageData": listCalendarPageData,
  "calendar.upsertCalendarEvent": upsertCalendarEvent,
  "calendar.deleteCalendarEvent": deleteCalendarEvent,
};

export const calendarMutations = [
  "calendar.upsertCalendarEvent",
  "calendar.deleteCalendarEvent",
];
