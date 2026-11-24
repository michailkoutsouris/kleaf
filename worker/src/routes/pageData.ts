import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  customerSales,
  inventorySuppliers,
  purchaseOrderItems,
  purchaseOrders,
  registerClosures,
  settings,
} from "../db/schema";
import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../lib/geo";
import { DEFAULT_CURRENCY_CODE, normalizeCurrencyCode } from "../lib/normalize";
import { bookingHandlers } from "./bookings";
import { catalogHandlers } from "./catalog";
import { customerSaleHandlers } from "./customerSales";
import { inventoryHandlers } from "./inventory";
import { purchaseOrderHandlers } from "./purchaseOrders";
import {
  buildRegisterClosureViews,
  registerClosureHandlers,
} from "./registerClosures";
import { rentalAgreementHandlers } from "./rentalAgreements";
import { repairOrderHandlers } from "./repairOrders";
import { serviceAppointmentHandlers } from "./serviceAppointments";
import { settingsHandlers } from "./settings";
import { vehicleSalesListingHandlers } from "./vehicleSalesListings";
import { vehicleHandlers } from "./vehicles";
import type { RpcCtx, RpcHandler } from "./types";

const DEFAULT_TEMPLATE_LIMIT = 2000;
const DEFAULT_BASE_REGISTER_AMOUNT = 100;
const BUSINESS_TIME_ZONE = "Europe/Athens";

// Handlers this page-data layer composes (no registry import → no cycle).
// Customers moved to the business file (ADR-0002), so its customer reads only
// work again once this module is ported too.
const HANDLERS: Record<string, RpcHandler> = {
  ...customerSaleHandlers,
  ...catalogHandlers,
  ...inventoryHandlers,
  ...purchaseOrderHandlers,
  ...registerClosureHandlers,
  ...settingsHandlers,
  ...vehicleHandlers,
  ...repairOrderHandlers,
  ...serviceAppointmentHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...bookingHandlers,
};

const run = <T>(ctx: RpcCtx, name: string, args: Record<string, unknown> = {}): Promise<T> =>
  HANDLERS[name]({ ...ctx, args }) as Promise<T>;

// ── helpers ─────────────────────────────────────────────────────────────────
const numberOrZero = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const roundMoney = (v: number) => Math.round(numberOrZero(v) * 100) / 100;
const sanitizeMoney = (v: number | undefined | null, fallback = 0) => {
  const n = Number(v);
  return Number.isNaN(n) || !Number.isFinite(n) ? roundMoney(fallback) : roundMoney(n);
};
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// Lenient phone normalization (parity with src/shared toCompatiblePhone): prefer
// E.164, else fall back to the trimmed value, dropping prefix-only/empty.
function toCompatiblePhone(value: unknown, ctx: PhoneContext = {}): string | undefined {
  const raw = value == null ? undefined : String(value);
  const normalized = normalizePhoneToE164(raw, ctx);
  if (normalized) return normalized;
  const next = (raw ?? "").trim();
  if (!next || isPhonePrefixOnly(next, ctx)) return undefined;
  return next;
}

function computeCoreBillPaidAmount(status: "unpaid" | "partial" | "paid", totalAmount: number, nextPaidAmount: number | undefined | null, fallbackPaidAmount = 0) {
  if (status === "paid") return sanitizeMoney(totalAmount, totalAmount);
  if (status === "unpaid") return 0;
  const normalized = sanitizeMoney(nextPaidAmount, fallbackPaidAmount);
  return Math.max(0, Math.min(sanitizeMoney(totalAmount, 0), normalized));
}
function tzParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return {
    year: parts.find((p) => p.type === "year")?.value ?? "0000",
    month: parts.find((p) => p.type === "month")?.value ?? "01",
    day: parts.find((p) => p.type === "day")?.value ?? "01",
  };
}
const getDateKey = (d: Date) => { const { year, month, day } = tzParts(d); return `${year}-${month}-${day}`; };
const getMonthKey = (d: Date) => { const { year, month } = tzParts(d); return `${year}-${month}`; };
function addDays(date: Date, days: number) { const next = new Date(date); next.setUTCDate(next.getUTCDate() + days); return next; }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSupplier(row: any) {
  return {
    id: row.id, name: row.name, taxId: row.taxId ?? "", phone: toCompatiblePhone(row.phone, { defaultCountryAlpha2: "GR" }),
    email: row.email || undefined, createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt ?? row.createdAt).toISOString(), version: row.version ?? 1,
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapBill(row: any) {
  return {
    id: row.id, supplierId: row.supplierId ?? 0, amount: Number(row.amount ?? 0), status: row.status ?? "unpaid",
    name: row.name ?? String(row.id ?? ""),
    paidAmount: Number(row.paidAmount ?? 0), date: row.date ?? "", createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt ?? row.createdAt).toISOString(), version: row.version ?? 1,
    hasItemLines: Boolean(row.hasItemLines), orderStatus: row.orderStatus,
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSale(row: any) {
  return {
    id: row.id, date: row.date, posAmount: Number(row.cardSales ?? 0), totalAmount: Number(row.totalSales ?? 0),
    registerAmount: Number(row.closingCash ?? 0), openingCash: row.openingCash != null ? Number(row.openingCash) : undefined,
    createdAt: new Date(row.createdAt).toISOString(), updatedAt: new Date(row.updatedAt ?? row.createdAt).toISOString(), version: 1,
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCustomer(row: any) {
  return {
    id: row.publicId, store_id: 0, customer_type: row.customerType ?? "individual", full_name: row.fullName,
    avatar_url: row.avatarUrl ?? null, company_name: row.companyName ?? null, tax_id: row.taxId ?? null,
    tax_office: row.taxOffice ?? null, email: row.email ?? null, phone: toCompatiblePhone(row.phone, { country: row.country, countryCode: row.countryCode }) ?? null,
    address: row.address ?? null, city: row.city ?? null, postal_code: row.postalCode ?? null, country: row.country ?? "GRC",
    customer_since: row.customerSince ?? new Date(row.createdAt).toISOString(), last_purchase_date: row.lastPurchaseDate ?? null,
    total_purchases: Number(row.totalPurchases ?? 0), total_visits: Number(row.totalVisits ?? 0),
    average_purchase_value: Number(row.averagePurchaseValue ?? 0), customer_segment: row.customerSegment ?? "new",
    preferred_contact_method: row.preferredContactMethod ?? "email", marketing_consent: Boolean(row.marketingConsent),
    notes: row.notes ?? null, is_active: row.isActive !== false, created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(), created_by: 0, version: 1,
  };
}

type CoreSupplier = ReturnType<typeof mapSupplier>;
type CoreBill = ReturnType<typeof mapBill>;
type CoreSale = ReturnType<typeof mapSale>;

function calculateCoreMetrics(suppliers: CoreSupplier[], bills: CoreBill[], sales: CoreSale[], baseRegisterAmount: number) {
  const paidAmount = roundMoney(bills.reduce((s, b) => s + numberOrZero(b.paidAmount), 0));
  const outstandingAmount = roundMoney(bills.reduce((s, b) => s + Math.max(0, numberOrZero(b.amount) - numberOrZero(b.paidAmount)), 0));
  const totalRevenue = roundMoney(sales.reduce((s, x) => s + numberOrZero(x.totalAmount), 0));
  const totalPos = roundMoney(sales.reduce((s, x) => s + numberOrZero(x.posAmount), 0));
  const totalCash = roundMoney(sales.reduce((s, x) => s + Math.max(0, numberOrZero(x.totalAmount) - numberOrZero(x.posAmount)), 0));
  const totalCashVariance = roundMoney(sales.reduce((s, x) => {
    const openingCash = numberOrZero(x.openingCash ?? baseRegisterAmount);
    const cashSales = Math.max(0, numberOrZero(x.totalAmount) - numberOrZero(x.posAmount));
    return s + Math.max(0, numberOrZero(x.registerAmount) - (openingCash + cashSales));
  }, 0));
  return {
    suppliersTab: { supplierCount: suppliers.length, outstandingAmount, paidAmount, billCount: bills.length },
    salesTab: { totalRevenue, totalPos, totalCash, totalCashVariance },
    billsTab: { outstandingAmount, paidAmount, billCount: bills.length, supplierCount: suppliers.length },
  };
}

function calculateDashboardMetrics(bills: CoreBill[], sales: CoreSale[]) {
  const today = new Date();
  const todayKey = getDateKey(today);
  const yesterdayKey = getDateKey(addDays(today, -1));
  const currentMonthKey = getMonthKey(today);
  const lastMonthKey = getMonthKey(addDays(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), -1));
  const sum = (rows: CoreSale[]) => roundMoney(rows.reduce((s, x) => s + numberOrZero(x.totalAmount), 0));
  return {
    totalBills: bills.length,
    unpaidAmount: roundMoney(bills.reduce((s, b) => b.status === "paid" ? s : s + Math.max(0, numberOrZero(b.amount) - numberOrZero(b.paidAmount)), 0)),
    todaySales: sum(sales.filter((x) => x.date === todayKey)),
    yesterdaySales: sum(sales.filter((x) => x.date === yesterdayKey)),
    monthSales: sum(sales.filter((x) => x.date.startsWith(currentMonthKey))),
    lastMonthSales: sum(sales.filter((x) => x.date.startsWith(lastMonthKey))),
    allTimeIncome: sum(sales),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateCustomerServiceMetrics = (stats: any) => ({
  totalCustomers: numberOrZero(stats?.total_customers), newThisMonth: numberOrZero(stats?.new_this_month),
  vipCustomers: numberOrZero(stats?.vip_customers), avgPurchaseValue: roundMoney(numberOrZero(stats?.avg_purchase_value)),
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calculateReportsMetrics(sales: any[]) {
  const totalRevenue = roundMoney(sales.reduce((s, x) => s + numberOrZero(x.amount), 0));
  const totalTransactions = sales.length;
  const customersWithSales = new Set(sales.filter((x) => x.customerId != null).map((x) => String(x.customerId))).size;
  return { customersWithSales, totalRevenue, totalTransactions, averageTransaction: totalTransactions > 0 ? roundMoney(totalRevenue / totalTransactions) : 0 };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calculateRegisterClosureMetrics(closures: any[]) {
  return {
    totalCashSales: roundMoney(closures.reduce((s, c) => s + numberOrZero(c.cashSales), 0)),
    totalDeclaredSales: roundMoney(closures.reduce((s, c) => s + numberOrZero(c.totalSales), 0)),
    totalCardSales: roundMoney(closures.reduce((s, c) => s + numberOrZero(c.cardSales), 0)),
    totalCashMismatch: roundMoney(closures.reduce((s, c) =>
      s + (c.warnings ?? []).reduce((ws: number, w: { type?: string; variance?: number }) =>
        w.type !== "cash_total_mismatch" ? ws : ws + Math.abs(numberOrZero(w.variance)), 0), 0)),
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateProductsMetrics = (templates: any[], catalog: any[]) => {
  const activeCatalogCount = catalog.filter((i) => i.isActive !== false).length;
  return { catalogCount: catalog.length, activeCatalogCount, inactiveCatalogCount: Math.max(0, catalog.length - activeCatalogCount), templateCount: templates.length };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateProcurementMetrics = (suppliers: any[], orders: any[]) => {
  const active = new Set(["pending", "approved", "ordered", "partial"]);
  return {
    suppliers: suppliers.length,
    activeOrders: orders.filter((o) => active.has(o.status ?? "")).length,
    receivedOrders: orders.filter((o) => o.status === "received").length,
    pendingValue: roundMoney(orders.filter((o) => active.has(o.status ?? "")).reduce((s, o) => s + numberOrZero(o.total), 0)),
  };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateAccommodationMetrics = (bookings: any[]) => ({
  totalBookings: bookings.length,
  confirmedBookings: bookings.filter((b) => (b.bookingStatus ?? "confirmed") === "confirmed").length,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calculateVehiclesMetrics(a: { vehicles: any[]; repairOrders: any[]; appointments: any[]; listings: any[]; rentals: any[] }) {
  const startOfWeek = new Date();
  startOfWeek.setUTCHours(0, 0, 0, 0);
  startOfWeek.setUTCDate(startOfWeek.getUTCDate() - startOfWeek.getUTCDay());
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setUTCDate(endOfWeek.getUTCDate() + 7);
  const openStatuses = new Set(["draft", "estimate", "approved", "in_progress", "awaiting_parts"]);
  return {
    totalVehicles: a.vehicles.length,
    customerVehicles: a.vehicles.filter((v) => v.ownership === "customer").length,
    dealerStock: a.vehicles.filter((v) => v.ownership === "dealer_stock").length,
    rentalFleet: a.vehicles.filter((v) => v.ownership === "rental_fleet").length,
    openRepairOrders: a.repairOrders.filter((o) => openStatuses.has(o.status ?? "")).length,
    upcomingThisWeek: a.appointments.filter((ap) => {
      if (ap.source === "closure") return false;
      if (!ap.scheduledStart) return false;
      const ts = new Date(ap.scheduledStart).getTime();
      return ts >= startOfWeek.getTime() && ts < endOfWeek.getTime() && ap.status !== "cancelled" && ap.status !== "completed";
    }).length,
    listingsAvailable: a.listings.filter((l) => l.listingStatus === "available").length,
    activeRentals: a.rentals.filter((r) => r.agreementStatus === "active" || r.agreementStatus === "overdue").length,
  };
}

// ── core/dashboard direct rows ───────────────────────────────────────────────
async function getCorePageRows(db: Db, orgId: string) {
  const [supplierRows, orderRows, orderItemRows, closureRows, saleRows, settingsRows] = await Promise.all([
    db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, orgId)),
    db.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.organizationId, orgId)),
    db.select().from(registerClosures).where(eq(registerClosures.organizationId, orgId)),
    db.select().from(customerSales).where(eq(customerSales.organizationId, orgId)),
    db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1),
  ]);
  const settingsRow = settingsRows[0] ?? null;
  const supplierByPublicId = new Map(supplierRows.filter((s) => s.deletedAt == null).map((s) => [s.publicId, s] as const));
  const itemCountByOrder = new Map<string, number>();
  for (const item of orderItemRows) {
    if (item.deletedAt != null || !item.purchaseOrderId) continue;
    itemCountByOrder.set(item.purchaseOrderId, (itemCountByOrder.get(item.purchaseOrderId) ?? 0) + 1);
  }

  const coreSuppliers = supplierRows
    .filter((s) => s.deletedAt == null)
    .slice().sort((l, r) => (l.companyName ?? "").localeCompare(r.companyName ?? ""))
    .map((s) => ({ id: s.publicId, name: s.companyName, taxId: s.taxId ?? "", phone: toCompatiblePhone(s.phone, { country: s.country ?? undefined }), email: s.email ?? undefined, createdAt: s.createdAt, updatedAt: s.updatedAt ?? s.createdAt, version: s.version ?? 1 }));

  const orderDateKey = (o: typeof orderRows[number]) => o.orderDate ?? new Date(Number(o.createdAt)).toISOString().slice(0, 10);
  const coreBills = orderRows
    .filter((o) => o.deletedAt == null && o.status !== "cancelled")
    .sort((l, r) => orderDateKey(r).localeCompare(orderDateKey(l)) || Number(r.updatedAt ?? r.createdAt) - Number(l.updatedAt ?? l.createdAt) || r.publicId.localeCompare(l.publicId))
    .map((o) => {
      const supplier = o.supplierId ? supplierByPublicId.get(o.supplierId) : undefined;
      const amount = Number(o.totalAmount ?? 0);
      const paymentStatus = (o.paymentStatus ?? "unpaid") as "unpaid" | "partial" | "paid";
      const itemCount = itemCountByOrder.get(o.publicId) ?? 0;
      // Expense title: item-based orders are named by their PO id; header-only
      // expenses use their free-text title (stored in notes), else the id.
      const name = itemCount > 0 ? o.publicId : (o.notes || o.publicId);
      return {
        id: o.publicId, supplierId: supplier?.publicId ?? "", amount, name,
        paidAmount: computeCoreBillPaidAmount(paymentStatus, amount, o.paidAmount, paymentStatus === "paid" ? amount : 0),
        status: paymentStatus === "paid" ? "paid" : paymentStatus === "partial" ? "partially_paid" : "unpaid",
        date: orderDateKey(o), createdAt: o.createdAt, updatedAt: o.updatedAt ?? o.createdAt, version: o.version ?? 1,
        hasItemLines: itemCount > 0, orderStatus: o.status ?? "draft",
      };
    });

  // Reconciliation semantics (warnings, aggregates, suggestions) live in ONE
  // place — the registerClosures route — so the list handler and this page
  // aggregate can never drift apart. Also carries locationId through.
  const { items: closureItems, suggestions } = buildRegisterClosureViews(
    closureRows,
    saleRows,
  );

  const coreSettings = typeof settingsRow?.deletedAt === "number"
    ? { baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT, currency: DEFAULT_CURRENCY_CODE }
    : { baseRegisterAmount: Number(settingsRow?.baseRegisterAmount ?? DEFAULT_BASE_REGISTER_AMOUNT), currency: normalizeCurrencyCode(settingsRow?.currency ?? undefined) || DEFAULT_CURRENCY_CODE };

  return { suppliers: coreSuppliers, bills: coreBills, closureData: { items: closureItems, suggestions }, settings: coreSettings };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildCorePagePayload(rows: { suppliers: any[]; bills: any[]; closureData: { items: any[] }; settings: any }) {
  const mappedSuppliers = rows.suppliers.map(mapSupplier);
  const mappedBills = rows.bills.map(mapBill);
  const mappedSales = rows.closureData.items.map(mapSale);
  const baseRegisterAmount = numberOrZero(rows.settings?.baseRegisterAmount) || DEFAULT_BASE_REGISTER_AMOUNT;
  return {
    suppliers: mappedSuppliers, bills: mappedBills, sales: mappedSales, settings: rows.settings,
    metrics: calculateCoreMetrics(mappedSuppliers, mappedBills, mappedSales, baseRegisterAmount),
  };
}

// ── handlers ─────────────────────────────────────────────────────────────────
const getCorePageData: RpcHandler = async (ctx) =>
  buildCorePagePayload(await getCorePageRows(ctx.db, ctx.session.organizationId));

const getDashboardPageData: RpcHandler = async (ctx) => {
  const core = buildCorePagePayload(await getCorePageRows(ctx.db, ctx.session.organizationId));
  return { ...core, metrics: calculateDashboardMetrics(core.bills, core.sales) };
};

const getCustomerServicePageData: RpcHandler = async (ctx) => {
  const stats = await run(ctx, "customers.getCustomerStats");
  return { customers: [], stats, metrics: calculateCustomerServiceMetrics(stats) };
};

const getPersonnelPageData: RpcHandler = async () => ({ personnel: [], metrics: calculatePersonnelMetricsEmpty() });
const calculatePersonnelMetricsEmpty = () => ({ totalPersonnel: 0, activePersonnel: 0, onLeavePersonnel: 0, contractorPersonnel: 0, departments: 0, contractsEndingSoon: 0 });

const getReportsPageData: RpcHandler = async (ctx) => {
  const [customers, sales] = await Promise.all([
    run<unknown[]>(ctx, "customers.listCustomers"),
    run<unknown[]>(ctx, "customerSales.listCustomerSales"),
  ]);
  return { customers: customers.map(mapCustomer), sales, metrics: calculateReportsMetrics(sales) };
};

const getRegisterClosurePageData: RpcHandler = async (ctx) => {
  const [closureData, settingsResult] = await Promise.all([
    run<{ items: unknown[]; suggestions: unknown[] }>(ctx, "registerClosures.listRegisterClosures"),
    run<{ baseRegisterAmount?: number; currency?: string } | null>(ctx, "settings.getSettings"),
  ]);
  return {
    closures: closureData.items, suggestions: closureData.suggestions,
    baseRegisterAmount: settingsResult?.baseRegisterAmount, currency: settingsResult?.currency,
    metrics: calculateRegisterClosureMetrics(closureData.items),
  };
};

const getProductsServicesPageData: RpcHandler = async (ctx) => {
  const args = ctx.args;
  const templates = await run<unknown[]>(ctx, "catalog.listTemplates", {
    query: args.query, type: args.type, sector: args.sector, limit: args.limit ?? DEFAULT_TEMPLATE_LIMIT,
  });
  const catalog = args.includeCatalog === false ? [] : await run<unknown[]>(ctx, "catalog.listCatalogItems");
  return { templates, catalog, metrics: calculateProductsMetrics(templates, catalog) };
};

const getInventoryPageData: RpcHandler = async () => ({
  items: [], categories: [],
  metrics: { totalItems: 0, activeItems: 0, lowStockItems: 0, outOfStockItems: 0, inventoryValue: 0 },
});

const getProcurementPageData: RpcHandler = async (ctx) => {
  const [suppliers, orders, inventoryItems] = await Promise.all([
    run<unknown[]>(ctx, "inventory.listInventorySuppliers"),
    run<unknown[]>(ctx, "purchaseOrders.listPurchaseOrders"),
    ctx.args.includeInventoryItems === true ? run<unknown[]>(ctx, "inventory.listInventoryItems") : Promise.resolve([] as unknown[]),
  ]);
  return { suppliers, orders, inventoryItems, metrics: calculateProcurementMetrics(suppliers, orders) };
};

const getVehiclesPageData: RpcHandler = async (ctx) => {
  const [vehicles, repairOrders, appointments, listings, rentals, customers, productsServices, inventoryItems] = await Promise.all([
    run<unknown[]>(ctx, "vehicles.listVehicles"),
    run<unknown[]>(ctx, "repairOrders.listRepairOrders"),
    run<unknown[]>(ctx, "serviceAppointments.listServiceAppointments"),
    run<unknown[]>(ctx, "vehicleSalesListings.listVehicleSalesListings"),
    run<unknown[]>(ctx, "rentalAgreements.listRentalAgreements"),
    run<unknown[]>(ctx, "customers.listCustomers"),
    run<unknown[]>(ctx, "catalog.listCatalogItems"),
    run<unknown[]>(ctx, "inventory.listInventoryItems"),
  ]);
  return {
    vehicles, repairOrders, appointments, listings, rentals,
    customers: customers.map(mapCustomer), productsServices, inventoryItems,
    metrics: calculateVehiclesMetrics({ vehicles, repairOrders, appointments, listings, rentals }),
  };
};

const getAppointmentsPageData: RpcHandler = async (ctx) => {
  const [appointments, customers] = await Promise.all([
    run<unknown[]>(ctx, "serviceAppointments.listServiceAppointments"),
    run<unknown[]>(ctx, "customers.listCustomers"),
  ]);
  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const appointmentRows = appointments as Array<{
    scheduledStart?: string;
    status?: string;
    source?: string;
  }>;
  const openStatuses = new Set(["scheduled", "confirmed", "in_progress"]);

  return {
    appointments,
    customers: customers.map(mapCustomer),
    metrics: {
      upcomingThisWeek: appointmentRows.filter((appointment) => {
        if (appointment.source === "closure") return false;
        const start = new Date(appointment.scheduledStart ?? "");
        return (
          Number.isFinite(start.getTime()) &&
          start >= now &&
          start < weekEnd &&
          openStatuses.has(appointment.status ?? "scheduled")
        );
      }).length,
    },
  };
};

const getAccommodationPageData: RpcHandler = async (ctx) => {
  const bookings = await run<unknown[]>(ctx, "bookings.listBookings");
  return { bookings, metrics: calculateAccommodationMetrics(bookings) };
};

export const pageDataHandlers: Record<string, RpcHandler> = {
  "pageData.getCorePageData": getCorePageData,
  "pageData.getDashboardPageData": getDashboardPageData,
  "pageData.getCustomerServicePageData": getCustomerServicePageData,
  "pageData.getPersonnelPageData": getPersonnelPageData,
  "pageData.getReportsPageData": getReportsPageData,
  "pageData.getRegisterClosurePageData": getRegisterClosurePageData,
  "pageData.getProductsServicesPageData": getProductsServicesPageData,
  "pageData.getInventoryPageData": getInventoryPageData,
  "pageData.getProcurementPageData": getProcurementPageData,
  "pageData.getAppointmentsPageData": getAppointmentsPageData,
  "pageData.getVehiclesPageData": getVehiclesPageData,
  "pageData.getAccommodationPageData": getAccommodationPageData,
};
