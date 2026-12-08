// The pages' read aggregates (pageData.*): each page's lists and metrics in one
// read, composed from the entity modules' own list reads. The entity modules
// never import each other for a page; this is the one place that does.
import { addDays, addMonths } from "../../../src/shared/business-dates";
import type { ClosureWarning } from "../../../src/shared/register-closure";
import { roundMoney as r2 } from "../../../src/shared/tax-engine";
import { ACTIVE_PURCHASE_ORDER_STATUSES, UPCOMING_APPOINTMENT_STATUSES, type AppointmentStatus } from "../../../src/shared/vocabularies";
import { owed, totalsByCurrency } from "../local/balances";
import { readSettings } from "../local/business-settings";
import { listBookings } from "./bookings";
import { listCatalogItems, listTemplates } from "./catalog";
import { listCustomers } from "./customers";
import { listCustomerSales } from "./customerSales";
import { listInventoryItems } from "./inventory";
import { listExpenses, listPurchaseOrders } from "./purchaseOrders";
import { listRegisterClosures } from "./registerClosures";
import { listRentalAgreements } from "./rentalAgreements";
import { listRepairOrders } from "./repairOrders";
import { listServiceAppointments } from "./serviceAppointments";
import { listInventorySuppliers } from "./suppliers";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { calculateVehiclesMetrics, listVehicles } from "./vehicles";
import { listVehicleSalesListings } from "./vehicleSalesListings";

/** A module's list read with no arguments. */
const all = <T>(read: (ctx: LocalRpcCtx) => Promise<T>, ctx: LocalRpcCtx) => read({ ...ctx, args: {} });

// ── dashboard (spec story 110) ──────────────────────────────────────────────
// The Expenses tab's expenses, the register closures as the days' takings, and
// today's, this month's and all-time totals. Its Needs attention list is
// reminders.listReminders.

type Expense = { amount: number; currency: string | null; paidAmount: number; status: string };
type ClosureView = { id: string; date: string; cardSales: number; totalSales: number; closingCash: number; openingCash: number; createdAt: number; updatedAt: number | null };
type DaySale = ReturnType<typeof mapSale>;


/** A register closure as the dashboard's day of takings. */
function mapSale(c: ClosureView) {
  return {
    id: c.id,
    date: c.date,
    posAmount: c.cardSales,
    totalAmount: c.totalSales,
    registerAmount: c.closingCash,
    openingCash: c.openingCash,
    createdAt: new Date(c.createdAt).toISOString(),
    updatedAt: new Date(c.updatedAt ?? c.createdAt).toISOString(),
  };
}

/**
 * What the bills still owe, one total per currency (a bill keeps its own; one
 * with none is in the business currency), never added across currencies.
 */
function unpaidAmounts(bills: Expense[], businessCurrency: string | null) {
  return totalsByCurrency(bills.map((b) => ({ currency: b.currency, amount: owed(b.amount, b.paidAmount, b.status) })), businessCurrency);
}

/** `today` is the business date: today's, this month's and last month's sales are the business time zone's. */
function dashboardMetrics(bills: Expense[], sales: DaySale[], today: string, businessCurrency: string | null) {
  const month = today.slice(0, 7);
  const lastMonth = addMonths(`${month}-01`, -1).slice(0, 7);
  const sum = (rows: DaySale[]) => r2(rows.reduce((s, x) => s + x.totalAmount, 0));
  return {
    totalBills: bills.length,
    unpaidAmounts: unpaidAmounts(bills, businessCurrency),
    todaySales: sum(sales.filter((x) => x.date === today)),
    yesterdaySales: sum(sales.filter((x) => x.date === addDays(today, -1))),
    monthSales: sum(sales.filter((x) => x.date.startsWith(month))),
    lastMonthSales: sum(sales.filter((x) => x.date.startsWith(lastMonth))),
    allTimeIncome: sum(sales),
  };
}

const getDashboardPageData = defineHandler(async (ctx) => {
  const [bills, closures, settings] = await Promise.all([all(listExpenses, ctx), all(listRegisterClosures, ctx), readSettings(ctx.db)]);
  const sales = closures.items.map(mapSale);
  return { bills, sales, metrics: dashboardMetrics(bills, sales, ctx.session.today, settings.currency) };
});

const getAccommodationPageData = defineHandler(async (ctx) => {
  const rows = await all(listBookings, ctx);
  return {
    bookings: rows,
    metrics: {
      totalBookings: rows.length,
      confirmedBookings: rows.filter((b) => b.bookingStatus === "confirmed").length,
    },
  };
});

const getProductsServicesPageData = defineHandler(async (ctx) => {
  const { query, type, sector, limit, includeCatalog } = ctx.args;
  const templates = await listTemplates({ ...ctx, args: { query, type, sector, limit: limit ?? 2000 } });
  const catalog = includeCatalog === false ? [] : await all(listCatalogItems, ctx);
  const activeCatalogCount = catalog.filter((item) => item.isActive).length;
  return {
    templates,
    catalog,
    metrics: {
      catalogCount: catalog.length,
      activeCatalogCount,
      inactiveCatalogCount: catalog.length - activeCatalogCount,
      templateCount: templates.length,
    },
  };
});

const getReportsPageData = defineHandler(async (ctx) => {
  const [customers, sales] = await Promise.all([all(listCustomers, ctx), all(listCustomerSales, ctx)]);
  const totalRevenue = r2(sales.reduce((sum, sale) => sum + sale.amount, 0));
  const totalTransactions = sales.length;
  return {
    customers,
    sales,
    metrics: {
      customersWithSales: new Set(sales.filter((s) => s.customerId != null).map((s) => s.customerId)).size,
      totalRevenue,
      totalTransactions,
      averageTransaction: totalTransactions > 0 ? r2(totalRevenue / totalTransactions) : 0,
    },
  };
});

const getProcurementPageData = defineHandler(async (ctx) => {
  const [suppliers, orders, inventoryItems] = await Promise.all([
    all(listInventorySuppliers, ctx),
    all(listPurchaseOrders, ctx),
    ctx.args.includeInventoryItems === true ? all(listInventoryItems, ctx) : [],
  ]);
  const active = orders.filter((o) => (ACTIVE_PURCHASE_ORDER_STATUSES as readonly string[]).includes(o.status));
  return {
    suppliers,
    orders,
    inventoryItems,
    metrics: {
      suppliers: suppliers.length,
      activeOrders: active.length,
      receivedOrders: orders.filter((o) => o.status === "received").length,
      pendingValue: r2(active.reduce((sum, o) => sum + o.total, 0)),
    },
  };
});

const getExpensesPageData = defineHandler(async (ctx) => {
  const [suppliers, bills] = await Promise.all([all(listInventorySuppliers, ctx), all(listExpenses, ctx)]);
  return { suppliers, bills };
});

const getRegisterClosurePageData = defineHandler(async (ctx) => {
  const [{ items, suggestions }, settings] = await Promise.all([all(listRegisterClosures, ctx), readSettings(ctx.db)]);
  const cashMismatch = (warnings: ClosureWarning[]) =>
    warnings.reduce((sum, w) => (w.type === "cash_total_mismatch" ? sum + Math.abs(w.variance) : sum), 0);
  return {
    closures: items,
    suggestions,
    baseRegisterAmount: settings.baseRegisterAmount,
    currency: settings.currency,
    metrics: {
      totalCashSales: r2(items.reduce((sum, c) => sum + c.cashSales, 0)),
      totalDeclaredSales: r2(items.reduce((sum, c) => sum + c.totalSales, 0)),
      totalCardSales: r2(items.reduce((sum, c) => sum + c.cardSales, 0)),
      totalCashMismatch: r2(items.reduce((sum, c) => sum + cashMismatch(c.warnings), 0)),
    },
  };
});

const getAppointmentsPageData = defineHandler(async (ctx) => {
  const [appointments, customers] = await Promise.all([all(listServiceAppointments, ctx), all(listCustomers, ctx)]);
  const now = Date.now();
  const weekEnd = now + 7 * 86_400_000;
  return {
    appointments,
    customers,
    metrics: {
      upcomingThisWeek: appointments.filter((appointment) => {
        if (appointment.source === "closure") return false;
        const start = Date.parse(appointment.scheduledStartUtc ?? "");
        return start >= now && start < weekEnd && UPCOMING_APPOINTMENT_STATUSES.includes((appointment.status ?? "scheduled") as AppointmentStatus);
      }).length,
    },
  };
});

const getVehiclesPageData = defineHandler(async (ctx) => {
  const [vehicles, repairOrders, appointments, listings, rentals, customers, productsServices, inventoryItems] = await Promise.all([
    all(listVehicles, ctx),
    all(listRepairOrders, ctx),
    all(listServiceAppointments, ctx),
    all(listVehicleSalesListings, ctx),
    all(listRentalAgreements, ctx),
    all(listCustomers, ctx),
    all(listCatalogItems, ctx),
    all(listInventoryItems, ctx),
  ]);
  return {
    vehicles, repairOrders, appointments, listings, rentals, customers,
    // The repair order dialog keys catalog items by publicId.
    productsServices: productsServices.map((item) => ({ ...item, publicId: item.id })),
    inventoryItems,
    metrics: calculateVehiclesMetrics({ vehicles, repairOrders, appointments, listings, rentals }, ctx.session.timeZone, ctx.session.today),
  };
});

export const pageDataHandlers = {
  "pageData.getDashboardPageData": getDashboardPageData,
  "pageData.getAccommodationPageData": getAccommodationPageData,
  "pageData.getProductsServicesPageData": getProductsServicesPageData,
  "pageData.getReportsPageData": getReportsPageData,
  "pageData.getProcurementPageData": getProcurementPageData,
  "pageData.getExpensesPageData": getExpensesPageData,
  "pageData.getRegisterClosurePageData": getRegisterClosurePageData,
  "pageData.getAppointmentsPageData": getAppointmentsPageData,
  "pageData.getVehiclesPageData": getVehiclesPageData,
} satisfies RpcTable<RpcHandler>;
