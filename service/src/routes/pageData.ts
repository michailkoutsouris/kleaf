// The pages' read aggregates (pageData.*): each page's lists and metrics in one
// read, composed from the entity modules' own list reads. The entity modules
// never import each other for a page; this is the one place that does.
import { addDays, addMonths, dateInTimeZone, DATE_RE } from "../../../src/shared/business-dates";
import { CONTRACT_ENDING_DAYS, dueThisWeek } from "../../../src/shared/schedule";
import { cashMismatch } from "../../../src/shared/register-closure";
import { roundMoney } from "../../../src/shared/rounding";
import {
  ACTIVE_PURCHASE_ORDER_STATUSES,
  isLiveExpense,
  ON_RENT_STATUSES,
  OPEN_REPAIR_ORDER_STATUSES,
  UPCOMING_APPOINTMENT_STATUSES,
} from "../../../src/shared/vocabularies";
import { currencyOf, inCurrency, owed, totalsByCurrency } from "../../../src/shared/balances";
import { salesByDay } from "../../../src/shared/sale-returns";
import type { LocalDb } from "../local/database";
import { inventorySuppliers, purchaseOrders } from "../local/schema";
import { readSettings } from "../local/business-settings";
import { listBookings } from "./bookings";
import { listCatalogItems } from "./catalog";
import { listCustomers } from "./customers";
import { listCustomerSales } from "./customerSales";
import { listInventoryItems } from "./inventory";
import { listPersonnel } from "./personnel";
import { listPurchaseOrders, orderReadModel } from "./purchaseOrders";
import { paymentViews } from "../local/payments";
import { listRegisterClosures } from "./registerClosures";
import { listRentalAgreements } from "./rentalAgreements";
import { listRepairOrders } from "./repairOrders";
import { listServiceAppointments } from "./serviceAppointments";
import { listSuppliers } from "./suppliers";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { listVehicles } from "./vehicles";
import { listVehicleSalesListings } from "./vehicleSalesListings";
import { matchesFields, SEARCH_FIELDS } from "../../../src/shared/search";

/** A module's list read with no arguments (every list read takes its arguments as optional filters). */
const all = <Args, T>(read: (ctx: LocalRpcCtx<Args>) => Promise<T>, ctx: LocalRpcCtx<object>) => read({ ...ctx, args: {} as Args });


/** Every live expense and order as the Expenses tab and the dashboard list them (not an RPC of its own). */
const listExpenses = async ({ db }: { db: LocalDb }) => {
  const [orders, suppliers, settings] = await Promise.all([
    db.select().from(purchaseOrders),
    db.select().from(inventorySuppliers),
    readSettings(db),
  ]);
  const supById = new Map(suppliers.filter((s) => s.deletedAt == null).map((s) => [s.publicId, s]));
  const paymentsByOrder = paymentViews(db, "purchase_order");
  const visible = orders.filter((o) => o.deletedAt == null && isLiveExpense(o));
  return visible
      .map((o) => ({ o, read: orderReadModel(o, settings) }))
      .sort(({ o: l, read: lr }, { o: r, read: rr }) =>
        rr.date.localeCompare(lr.date) ||
        r.updatedAt - l.updatedAt ||
        r.publicId.localeCompare(l.publicId),
      )
      .map(({ o, read }) => {
        return {
          id: o.publicId,
          supplierId: supById.get(o.supplierId ?? "")?.publicId ?? "",
          // An expense's title is its notes; an order has none.
          name: o.kind === "expense" ? o.notes || null : null,
          amount: o.totalAmount ?? 0,
          currency: read.currency,
          paidAmount: read.paidAmount,
          payments: paymentsByOrder.get(o.publicId) ?? [],
          status: read.paymentStatus,
          date: read.date,
          dueDate: read.dueDate,
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
          version: o.version ?? 1,
          kind: o.kind,
          orderStatus: o.status,
        };
      });
};

// The dashboard (spec story 110): the Expenses tab's expenses, the register
// closures (as registerClosures.list returns them) as the days' takings, and
// today's, this month's and all-time totals. Its Needs attention list is
// reminders.listReminders.

type Expense = { amount: number; currency: string | null; paidAmount: number; status: string };
/** A register closure is the dashboard's day of takings: its date, totalSales and currency. */
type DaySale = { date: string; totalSales: number; currency: string | null };

/**
 * What the bills still owe, one total per currency (a bill keeps its own; one
 * with none is in the business currency), never added across currencies.
 */
function unpaidAmounts(bills: Expense[], businessCurrency: string | null) {
  return totalsByCurrency(
    bills.map((b) => ({ currency: b.currency, amount: owed(b.amount, b.paidAmount, b.status, b.currency ?? businessCurrency) })),
    businessCurrency,
  );
}

/** `today` is the business date: today's, this month's and last month's sales are the business time zone's. */
function dashboardMetrics(bills: Expense[], sales: DaySale[], today: string, businessCurrency: string | null) {
  const month = today.slice(0, 7);
  const lastMonth = addMonths(`${month}-01`, -1).slice(0, 7);
  const sum = (rows: DaySale[]) => totalsByCurrency(rows.map((x) => ({ currency: x.currency, amount: x.totalSales })), businessCurrency);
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

type Figures = { netAmount: number; taxAmount: number; lineTotal: number };
type QuarterSale = { date: string; amount: number; currency: string | null; items: readonly Figures[]; returns: ReadonlyArray<{ date: string; amount: number; items: readonly Figures[] }> };

/**
 * The business year's four quarters of tax, each line's net and tax as the tax
 * engine saved them (lineTotal is the gross), and the quarter's gross per day,
 * each one per currency. What came back counts negative in the quarter of its own
 * day. Dates are business dates, so the quarter is read from the date itself.
 */
function vatQuarters(sales: QuarterSale[], year: string, businessCurrency: string | null) {
  type Line = { currency: string | null; amount: number };
  const quarters = [1, 2, 3, 4].map((quarter) => ({ quarter, lines: 0, net: [] as Line[], vat: [] as Line[], gross: [] as Line[], days: new Map<string, Line[]>() }));
  const count = (row: { date: string; amount: number; items: readonly Figures[] }, currency: string | null, sign: 1 | -1) => {
    const q = row.date?.slice(0, 4) === year ? quarters[Math.floor((Number(row.date.slice(5, 7)) - 1) / 3)] : undefined;
    if (!q) return;
    for (const item of row.items) {
      if (sign > 0) q.lines += 1;
      q.net.push({ currency, amount: sign * item.netAmount });
      q.vat.push({ currency, amount: sign * item.taxAmount });
      q.gross.push({ currency, amount: sign * item.lineTotal });
    }
    const day = row.date.slice(0, 10);
    q.days.set(day, [...(q.days.get(day) ?? []), { currency, amount: sign * row.amount }]);
  };
  for (const sale of sales) {
    const currency = currencyOf(sale, businessCurrency);
    count(sale, currency, 1);
    for (const back of sale.returns) count(back, currency, -1);
  }
  return quarters.map(({ net, vat, gross, days, ...q }) => ({
    ...q,
    net: totalsByCurrency(net, businessCurrency),
    vat: totalsByCurrency(vat, businessCurrency),
    gross: totalsByCurrency(gross, businessCurrency),
    days: [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([date, rows]) => totalsByCurrency(rows, businessCurrency).map(({ currency, amount }) => ({ date, currency, total: amount }))),
  }));
}

const getReportsPageData = defineHandler("pageData.getReportsPageData", async (ctx) => {
  const [customers, sales, settings] = await Promise.all([all(listCustomers, ctx), all(listCustomerSales, ctx), readSettings(ctx.db)]);
  const businessCurrency = settings.currency;
  // What was sold, less what came back.
  const revenue = totalsByCurrency(salesByDay(sales), businessCurrency);
  const vatYear = ctx.session.today.slice(0, 4);
  return {
    customers,
    sales,
    vat: { year: Number(vatYear), quarters: vatQuarters(sales, vatYear, businessCurrency) },
    metrics: {
      customersWithSales: new Set(sales.filter((s) => s.customerId != null).map((s) => s.customerId)).size,
      revenue,
      totalTransactions: sales.length,
      /** Each currency's revenue over its own sales. */
      averageTransaction: revenue.map(({ currency, amount }) => ({
        currency,
        amount: roundMoney(amount / inCurrency(sales, currency, businessCurrency).length, currency),
      })),
    },
  };
});

const getProcurementPageData = defineHandler("pageData.getProcurementPageData", async (ctx) => {
  const [suppliers, orders, settings] = await Promise.all([
    all(listSuppliers, ctx),
    all(listPurchaseOrders, ctx),
    readSettings(ctx.db),
  ]);
  const active = orders.filter((o) => (ACTIVE_PURCHASE_ORDER_STATUSES as readonly string[]).includes(o.status));
  return {
    suppliers,
    orders,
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
  // Each closure counts in the currency it was made in.
  const total = (amount: (closure: (typeof items)[number]) => number) =>
    totalsByCurrency(items.map((c) => ({ currency: c.currency, amount: amount(c) })), settings.currency);
  return {
    closures: items,
    suggestions,
    baseRegisterAmount: settings.baseRegisterAmount,
    currency: settings.currency,
    metrics: {
      totalCashSales: total((c) => c.cashSales),
      totalDeclaredSales: total((c) => c.totalSales),
      totalCardSales: total((c) => c.cardSales),
      totalCashMismatch: total((c) => cashMismatch(c.warnings)),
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
      openAppointments: appointments.filter((appointment) => UPCOMING_APPOINTMENT_STATUSES.includes(appointment.status)).length,
      upcomingThisWeek: dueThisWeek(appointments, ctx.session.today, ctx.args.weekStartsOn).length,
    },
  };
});

const getVehiclesPageData = defineHandler("pageData.getVehiclesPageData", async (ctx) => {
  const [vehicles, repairOrders, appointments, listings, rentals, customers] = await Promise.all([
    all(listVehicles, ctx),
    all(listRepairOrders, ctx),
    all(listServiceAppointments, ctx),
    all(listVehicleSalesListings, ctx),
    all(listRentalAgreements, ctx),
    all(listCustomers, ctx),
  ]);
  return {
    vehicles, repairOrders, appointments, listings, rentals, customers,
    metrics: {
      totalVehicles: vehicles.length,
      customerVehicles: vehicles.filter((v) => v.ownership === "customer").length,
      dealerStock: vehicles.filter((v) => v.ownership === "dealer_stock").length,
      rentalFleet: vehicles.filter((v) => v.ownership === "rental_fleet").length,
      openRepairOrders: repairOrders.filter((o) => OPEN_REPAIR_ORDER_STATUSES.includes(o.status)).length,
      upcomingThisWeek: dueThisWeek(appointments, ctx.session.today, ctx.args.weekStartsOn).length,
      listingsAvailable: listings.filter((l) => l.listingStatus === "available").length,
      activeRentals: rentals.filter((r) => ON_RENT_STATUSES.includes(r.agreementStatus)).length,
    },
  };
});

/** One vehicle's page: the vehicle, its repair orders, appointments, listings and rentals, and the customers they name. */
const getVehicleDetailPageData = defineHandler("pageData.getVehicleDetailPageData", async (ctx) => {
  const id = ctx.args.id;
  const [vehicles, repairOrders, appointments, listings, rentals, customers] = await Promise.all([
    all(listVehicles, ctx),
    all(listRepairOrders, ctx),
    all(listServiceAppointments, ctx),
    all(listVehicleSalesListings, ctx),
    all(listRentalAgreements, ctx),
    all(listCustomers, ctx),
  ]);
  const ofVehicle = <T extends { vehicleId?: string | null }>(rows: T[]) => rows.filter((row) => row.vehicleId === id);
  const vehicle = vehicles.find((v) => v.publicId === id) ?? null;
  const related = {
    repairOrders: ofVehicle(repairOrders),
    appointments: ofVehicle(appointments),
    listings: ofVehicle(listings),
    rentals: ofVehicle(rentals),
  };
  const named = new Set<string | null | undefined>([
    vehicle?.customerId,
    ...related.repairOrders.map((r) => r.customerId),
    ...related.appointments.map((a) => a.customerId),
    ...related.listings.map((l) => l.soldToCustomerId),
    ...related.rentals.map((r) => r.customerId),
  ]);
  return { vehicle, ...related, customers: customers.filter((c) => named.has(c.id)) };
});

const getPersonnelPageData = defineHandler("pageData.getPersonnelPageData", async (ctx) => {
  const personnel = await all(listPersonnel, ctx);
  const { today, timeZone } = ctx.session;
  // A contract's last day on the business calendar (a stored timestamp is read in the business time zone).
  const endDay = (endDate: string | null | undefined) =>
    !endDate ? "" : DATE_RE.test(endDate) ? endDate : dateInTimeZone(timeZone, Date.parse(endDate));
  const horizon = addDays(today, CONTRACT_ENDING_DAYS);
  return {
    personnel,
    metrics: {
      totalPersonnel: personnel.length,
      activePersonnel: personnel.filter((person) => person.employmentStatus === "active").length,
      onLeavePersonnel: personnel.filter((person) => person.employmentStatus === "on_leave").length,
      /** The staff whose contract ends today or within CONTRACT_ENDING_DAYS, the soonest first. */
      contractsEndingSoon: personnel
        .map((person) => ({ id: person.id, endDay: endDay(person.endDate) }))
        .filter(({ endDay: day }) => day !== "" && day >= today && day <= horizon)
        .sort((left, right) => left.endDay.localeCompare(right.endDay))
        .map(({ id }) => id),
    },
  };
});

/** How many matches each kind of record shows, so the palette stays scannable. */
const SEARCH_RESULT_LIMIT = 5;

/** The first matches of each searchable kind: a case-insensitive substring of any listed field. */
const searchRecords = defineHandler("pageData.searchRecords", async (ctx) => {
  const query = ctx.args.query;
  const [customers, inventoryItems, suppliers, catalogItems, vehicles] = await Promise.all([
    all(listCustomers, ctx),
    all(listInventoryItems, ctx),
    all(listSuppliers, ctx),
    all(listCatalogItems, ctx),
    all(listVehicles, ctx),
  ]);
  // Folded in JS, not SQL LIKE: SQLite folds ASCII only, and names are often Greek.
  const pick = <T>(rows: T[], fields: (row: T) => Array<string | null | undefined>) =>
    rows.filter((row) => matchesFields(fields(row), query)).slice(0, SEARCH_RESULT_LIMIT);
  return {
    customers: pick(customers, SEARCH_FIELDS.customer),
    inventoryItems: pick(inventoryItems, SEARCH_FIELDS.inventoryItem),
    suppliers: pick(suppliers, SEARCH_FIELDS.supplier),
    catalogItems: pick(catalogItems, SEARCH_FIELDS.catalogItem),
    vehicles: pick(vehicles, SEARCH_FIELDS.vehicle),
  };
});

export const pageDataHandlers = {
  "pageData.searchRecords": searchRecords,
  "pageData.getDashboardPageData": getDashboardPageData,
  "pageData.getAccommodationPageData": getAccommodationPageData,
  "pageData.getReportsPageData": getReportsPageData,
  "pageData.getProcurementPageData": getProcurementPageData,
  "pageData.getExpensesPageData": getExpensesPageData,
  "pageData.getRegisterClosurePageData": getRegisterClosurePageData,
  "pageData.getAppointmentsPageData": getAppointmentsPageData,
  "pageData.getVehiclesPageData": getVehiclesPageData,
  "pageData.getVehicleDetailPageData": getVehicleDetailPageData,
  "pageData.getPersonnelPageData": getPersonnelPageData,
} satisfies RpcTable<RpcHandler>;
