// The dashboard's page data on the business file (spec story 110): the
// Expenses tab's suppliers and expenses, the register closures as the days'
// takings, and the settings, with today's, this month's and all-time totals.
// The Needs attention list beside it is reminders.listReminders.
import { addDays, addMonths, businessToday } from "../../../src/shared/business-dates";
import { listCoreSupplierOrders } from "./purchaseOrders";
import { listRegisterClosures } from "./registerClosures";
import { getSettings } from "./settings";
import { listCoreSuppliers } from "./suppliers";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler } from "./types";
import { roundMoney as r2 } from "../../../src/shared/tax-engine";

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
    version: 1,
  };
}

/**
 * What the bills still owe, one total per currency (a bill keeps its own; one
 * with none is in the business currency), never added across currencies.
 */
function unpaidAmounts(bills: Expense[], businessCurrency: string | null) {
  const totals = new Map<string | null, number>();
  for (const b of bills) {
    if (b.status === "paid") continue;
    const currency = b.currency ?? businessCurrency;
    totals.set(currency, (totals.get(currency) ?? 0) + Math.max(0, b.amount - b.paidAmount));
  }
  return [...totals]
    .map(([currency, amount]) => ({ currency, amount: r2(amount) }))
    .filter(({ amount }) => amount > 0)
    .sort((a, b) => String(a.currency).localeCompare(String(b.currency)));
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

/** Another module's read, called directly (a renamed one fails to compile); the shape is that module's. */
const read = <T>(handler: RpcHandler, ctx: LocalRpcCtx) => handler({ ...ctx, args: {} }) as Promise<T>;

const getDashboardPageData: RpcHandler = async (ctx) => {
  const [suppliers, bills, closures, settings] = await Promise.all([
    read<unknown[]>(listCoreSuppliers, ctx),
    read<Expense[]>(listCoreSupplierOrders, ctx),
    read<{ items: ClosureView[] }>(listRegisterClosures, ctx),
    read<{ baseRegisterAmount: number; currency: string | null }>(getSettings, ctx),
  ]);
  const sales = closures.items.map(mapSale);
  return {
    suppliers,
    bills,
    sales,
    settings: { baseRegisterAmount: settings.baseRegisterAmount, currency: settings.currency },
    metrics: dashboardMetrics(bills, sales, businessToday(ctx.session), settings.currency),
  };
};

export const dashboardHandlers: Record<string, RpcHandler> = {
  "pageData.getDashboardPageData": getDashboardPageData,
};
