// The pages' read aggregates (pageData.*): each page's lists and metrics in one
// read, composed from the entity modules' own list reads. The entity modules
// never import each other for a page; this is the one place that does.
import { addDays, addMonths, dateInTimeZone } from "../../../src/shared/business-dates";
import { DATE_RE, dueThisWeek } from "../../../src/shared/schedule";
import type { ClosureWarning } from "../../../src/shared/register-closure";
import { roundMoney as r2 } from "../../../src/shared/tax-engine";
import { ACTIVE_PURCHASE_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import { owed, totalsByCurrency } from "../local/balances";
import { readSettings } from "../local/business-settings";
import { listBookings } from "./bookings";
import { listCatalogItems, listTemplates } from "./catalog";
import { TEMPLATE_LIST_MAX } from "../validation/catalog";
import { listCustomers } from "./customers";
import { listCustomerSales } from "./customerSales";
import { listInventoryItems } from "./inventory";
import { listPersonnel } from "./personnel";
import { listExpenses, listPurchaseOrders } from "./purchaseOrders";
import { listRegisterClosures } from "./registerClosures";
import { listRentalAgreements } from "./rentalAgreements";
import { listRepairOrders } from "./repairOrders";
import { listServiceAppointments } from "./serviceAppointments";
import { listInventorySuppliers } from "./suppliers";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { calculateVehiclesMetrics, listVehicles } from "./vehicles";
import { listVehicleSalesListings } from "./vehicleSalesListings";

/** A module's list read with no arguments (every list read takes its arguments as optional filters). */
const all = <Args, T>(read: (ctx: LocalRpcCtx<Args>) => Promise<T>, ctx: LocalRpcCtx<object>) => read({ ...ctx, args: {} as Args });

// ── dashboard (spec story 110) ──────────────────────────────────────────────
// The Expenses tab's expenses, the register closures (as registerClosures.list
// returns them) as the days' takings, and
// today's, this month's and all-time totals. Its Needs attention list is
// reminders.listReminders.

type Expense = { amount: number; currency: string | null; paidAmount: number; status: string };
/** A register closure is the dashboard's day of takings: its date and totalSales. */
type DaySale = { date: string; totalSales: number };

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
  const sum = (rows: DaySale[]) => r2(rows.reduce((s, x) => s + x.totalSales, 0));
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

const getDashboardPageData = defineHandler("pageData.getDashboardPageData", async (ctx) => {
  const [bills, closures, settings] = await Promise.all([listExpenses(ctx), all(listRegisterClosures, ctx), readSettings(ctx.db)]);
  const sales = closures.items;
  return { bills, sales, metrics: dashboardMetrics(bills, sales, ctx.session.today, settings.currency) };
});

const getAccommodationPageData = defineHandler("pageData.getAccommodationPageData", async (ctx) => {
  const rows = await all(listBookings, ctx);
  return {
    bookings: rows,
    metrics: {
      totalBookings: rows.length,
      confirmedBookings: rows.filter((b) => b.bookingStatus === "confirmed").length,
    },
  };
});

const getProductsServicesPageData = defineHandler("pageData.getProductsServicesPageData", async (ctx) => {
  const { query, type, sector, limit, includeCatalog } = ctx.args;
  const templates = await listTemplates({ ...ctx, args: { query, type, sector, limit: limit ?? TEMPLATE_LIST_MAX } });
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

type QuarterSale = { date: string; amount: number; items?: Array<{ lineTotal: number; netAmount: number; taxAmount: number }> };

/**
 * The business year's four quarters of tax, each line's net and tax as the tax
 * engine saved them (lineTotal is the gross), and the quarter's gross per day.
 * Sale dates are business dates, so the quarter is read from the date itself.
 */
function vatQuarters(sales: QuarterSale[], year: string) {
  const quarters = [1, 2, 3, 4].map((quarter) => ({ quarter, lines: 0, net: 0, vat: 0, gross: 0, days: new Map<string, number>() }));
  for (const sale of sales) {
    if (sale.date?.slice(0, 4) !== year) continue;
    const q = quarters[Math.floor((Number(sale.date.slice(5, 7)) - 1) / 3)];
    if (!q) continue;
    for (const item of sale.items ?? []) {
      q.lines += 1;
      q.net += item.netAmount;
      q.vat += item.taxAmount;
      q.gross += item.lineTotal;
    }
    const day = sale.date.slice(0, 10);
    q.days.set(day, (q.days.get(day) ?? 0) + sale.amount);
  }
  return quarters.map(({ days, ...q }) => ({
    ...q,
    net: r2(q.net),
    vat: r2(q.vat),
    gross: r2(q.gross),
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, total]) => ({ date, total: r2(total) })),
  }));
}

const getReportsPageData = defineHandler("pageData.getReportsPageData", async (ctx) => {
  const [customers, sales] = await Promise.all([all(listCustomers, ctx), all(listCustomerSales, ctx)]);
  const totalRevenue = r2(sales.reduce((sum, sale) => sum + sale.amount, 0));
  const totalTransactions = sales.length;
  const vatYear = ctx.session.today.slice(0, 4);
  return {
    customers,
    sales,
    vat: { year: Number(vatYear), quarters: vatQuarters(sales, vatYear) },
    metrics: {
      customersWithSales: new Set(sales.filter((s) => s.customerId != null).map((s) => s.customerId)).size,
      totalRevenue,
      totalTransactions,
      averageTransaction: totalTransactions > 0 ? r2(totalRevenue / totalTransactions) : 0,
    },
  };
});

const getProcurementPageData = defineHandler("pageData.getProcurementPageData", async (ctx) => {
  const [suppliers, orders, inventoryItems, settings] = await Promise.all([
    all(listInventorySuppliers, ctx),
    all(listPurchaseOrders, ctx),
    ctx.args.includeInventoryItems === true ? all(listInventoryItems, ctx) : [],
    readSettings(ctx.db),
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
      totalOrders: orders.length,
      /** What the open orders are worth, one total per currency: an order keeps its supplier's. */
      pendingValue: totalsByCurrency(active.map((o) => ({ currency: o.currency, amount: o.total })), settings.currency),
    },
  };
});

// The tab names its suppliers from the procurement read, which every tab of the page shares.
const getExpensesPageData = defineHandler("pageData.getExpensesPageData", async (ctx) => ({ bills: await listExpenses(ctx) }));

const getRegisterClosurePageData = defineHandler("pageData.getRegisterClosurePageData", async (ctx) => {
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

const getAppointmentsPageData = defineHandler("pageData.getAppointmentsPageData", async (ctx) => {
  const [appointments, customers] = await Promise.all([all(listServiceAppointments, ctx), all(listCustomers, ctx)]);
  return {
    appointments,
    customers,
    metrics: {
      totalAppointments: appointments.length,
      openAppointments: appointments.filter((appointment) => !["completed", "cancelled", "no_show"].includes(appointment.status ?? "scheduled")).length,
      upcomingThisWeek: dueThisWeek(appointments, ctx.session.today, ctx.args.weekStartsOn).length,
    },
  };
});

const getVehiclesPageData = defineHandler("pageData.getVehiclesPageData", async (ctx) => {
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
    vehicles, repairOrders, appointments, listings, rentals, customers, productsServices, inventoryItems,
    metrics: calculateVehiclesMetrics({ vehicles, repairOrders, appointments, listings, rentals }, ctx.session.today, ctx.args.weekStartsOn),
  };
});

const getPersonnelPageData = defineHandler("pageData.getPersonnelPageData", async (ctx) => {
  const personnel = await all(listPersonnel, ctx);
  const { today, timeZone } = ctx.session;
  // A contract's last day on the business calendar (a stored timestamp is read in the business time zone).
  const endDay = (endDate: string | null | undefined) =>
    !endDate ? "" : DATE_RE.test(endDate) ? endDate : dateInTimeZone(timeZone, Date.parse(endDate));
  const inThirtyDays = addDays(today, 30);
  return {
    personnel,
    metrics: {
      totalPersonnel: personnel.length,
      activePersonnel: personnel.filter((person) => person.employmentStatus === "active").length,
      onLeavePersonnel: personnel.filter((person) => person.employmentStatus === "on_leave").length,
      /** The staff whose contract ends today or in the next 30 days, the soonest first. */
      contractsEndingSoon: personnel
        .map((person) => ({ id: person.id, endDay: endDay(person.endDate) }))
        .filter(({ endDay: day }) => day !== "" && day >= today && day <= inThirtyDays)
        .sort((left, right) => left.endDay.localeCompare(right.endDay))
        .map(({ id }) => id),
    },
  };
});

// ── the command palette's record search ────────────────────────────────────
/** How many matches each kind of record shows, so the palette stays scannable. */
const SEARCH_RESULT_LIMIT = 5;

/** The first matches of each searchable kind: a case-insensitive substring of any listed field. */
const searchRecords = defineHandler("pageData.searchRecords", async (ctx) => {
  const query = String(ctx.args.query).trim().toLowerCase();
  const [customers, inventoryItems, suppliers, catalogItems, vehicles] = await Promise.all([
    all(listCustomers, ctx),
    all(listInventoryItems, ctx),
    all(listInventorySuppliers, ctx),
    all(listCatalogItems, ctx),
    all(listVehicles, ctx),
  ]);
  // JS lower-casing, not SQL LIKE: SQLite folds ASCII only, and names are often Greek.
  const pick = <T>(rows: T[], fields: (row: T) => Array<string | null | undefined>) =>
    rows.filter((row) => fields(row).some((field) => (field ?? "").toLowerCase().includes(query))).slice(0, SEARCH_RESULT_LIMIT);
  return {
    customers: pick(customers, (row) => [row.fullName, row.companyName, row.id, row.phone, row.email]),
    inventoryItems: pick(inventoryItems, (row) => [row.name, row.sku, row.id]),
    suppliers: pick(suppliers, (row) => [row.name, row.taxId, row.id]),
    catalogItems: pick(catalogItems, (row) => [row.customName, row.id]),
    vehicles: pick(vehicles, (row) => [row.make, row.model, `${row.make} ${row.model}`, row.licensePlate, row.publicId]),
  };
});

export const pageDataHandlers = {
  "pageData.searchRecords": searchRecords,
  "pageData.getDashboardPageData": getDashboardPageData,
  "pageData.getAccommodationPageData": getAccommodationPageData,
  "pageData.getProductsServicesPageData": getProductsServicesPageData,
  "pageData.getReportsPageData": getReportsPageData,
  "pageData.getProcurementPageData": getProcurementPageData,
  "pageData.getExpensesPageData": getExpensesPageData,
  "pageData.getRegisterClosurePageData": getRegisterClosurePageData,
  "pageData.getAppointmentsPageData": getAppointmentsPageData,
  "pageData.getVehiclesPageData": getVehiclesPageData,
  "pageData.getPersonnelPageData": getPersonnelPageData,
} satisfies RpcTable<RpcHandler>;
