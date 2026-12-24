// What the business made between two days: what it sold less what those goods had cost
// (../local/sale-costs.ts), by item, customer and month, with the expenses beside it. Only what is
// known counts as profit: sales whose goods have no known cost are a figure of their own.
import { and, eq, gte, isNull, lte } from "drizzle-orm";

import { totalsByCurrency } from "../../../src/shared/balances";
import { customerDisplayName } from "../../../src/shared/customer-name";
import { roundMoney, roundQuantity } from "../../../src/shared/rounding";
import { isLiveExpense } from "../../../src/shared/vocabularies";
import { HttpError } from "../lib/rpc-error";
import { readSettings } from "../local/business-settings";
import { costedLines, type CostedLine } from "../local/sale-costs";
import { customers, purchaseOrders } from "../local/schema";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";

/** Figures of some sales, without tax, less what came back of them. */
interface Figures {
  net: number;
  /** Of `net`: goods whose cost is known, services (no goods in them), and goods whose cost nobody knows. */
  knownNet: number;
  serviceNet: number;
  unknownNet: number;
  cost: number;
  /** What is left of the known goods and the services once the goods are paid for. */
  profit: number;
  /** `profit` of what it was made on, 0 to 1; null where no goods with a known cost are in it, or more came back than was sold. */
  margin: number | null;
}

function figures(lines: readonly CostedLine[], currency: string | null): Figures {
  const sum = (of: (line: CostedLine) => number) => roundMoney(lines.reduce((total, line) => total + of(line), 0), currency);
  const net = sum((line) => line.net);
  const knownNet = sum((line) => line.knownNet);
  const serviceNet = sum((line) => line.serviceNet);
  const cost = sum((line) => line.cost);
  const profit = roundMoney(knownNet + serviceNet - cost, currency);
  return { net, knownNet, serviceNet, unknownNet: roundMoney(net - knownNet - serviceNet, currency), cost, profit, margin: knownNet > 0 && knownNet + serviceNet > 0 ? profit / (knownNet + serviceNet) : null };
}

const getProfit = defineHandler("reports.getProfit", async ({ db, args }) => {
  if (args.from > args.to) throw new HttpError(400, "The from date must not be after the to date");
  const settings = await readSettings(db);
  const { currency, procurement } = settings;
  const all = costedLines(db, settings, args.from, args.to);
  // Costs are in the business currency: a sale in another cannot be set against them.
  const lines = all.filter(({ sale }) => (sale.currency ?? currency) === currency);
  const names = new Map(db.select().from(customers).all().map((customer) => [customer.publicId, customerDisplayName(customer)]));
  const expenses = db.select().from(purchaseOrders)
    .where(and(eq(purchaseOrders.kind, "expense"), isNull(purchaseOrders.deletedAt), gte(purchaseOrders.orderDate, args.from), lte(purchaseOrders.orderDate, args.to))).all()
    .filter((order) => isLiveExpense(order) && (order.currency ?? currency) === currency)
    .map((order) => ({ month: order.orderDate!.slice(0, 7), amount: (order.totalAmount ?? 0) - (order.taxAmount ?? 0) }));
  const spent = (month?: string) => roundMoney(expenses.reduce((total, one) => (month === undefined || one.month === month ? total + one.amount : total), 0), currency);

  const grouped = <Row>(keyOf: (line: CostedLine) => string, row: (key: string, lines: CostedLine[]) => Row) => {
    const groups = new Map<string, CostedLine[]>();
    for (const line of lines) {
      const group = groups.get(keyOf(line));
      if (group) group.push(line);
      else groups.set(keyOf(line), [line]);
    }
    return [...groups].map(([key, of]) => row(key, of));
  };
  const months = [...new Set([...lines.map(({ date }) => date.slice(0, 7)), ...expenses.map(({ month }) => month)])].sort();
  return {
    from: args.from,
    to: args.to,
    currency,
    /** Whether the costs this business types include tax; null until it has said. */
    costsIncludeTax: procurement.costsIncludeTax,
    totals: { ...figures(lines, currency), expenses: spent() },
    // A line with no catalog item (a repair's part, a rental, a vehicle) goes by its name.
    byItem: grouped(({ line }) => line.productServiceId ?? `:${line.name ?? ""}`, (key, of) => ({
      key,
      name: of.at(-1)!.line.name ?? "",
      quantity: roundQuantity(of.reduce((total, line) => total + line.quantity, 0)),
      ...figures(of, currency),
    })),
    byCustomer: grouped(({ sale }) => sale.customerId ?? "", (key, of) => ({ key, name: names.get(key) ?? "", ...figures(of, currency) })),
    byMonth: months.map((month) => ({ key: month, ...figures(lines.filter(({ date }) => date.startsWith(month)), currency), expenses: spent(month) })),
    /** Net sales in other currencies, which are in none of the figures. */
    otherCurrencies: totalsByCurrency(all.filter(({ sale }) => (sale.currency ?? currency) !== currency).map(({ sale, net }) => ({ currency: sale.currency, amount: net })), currency),
  };
});

export const profitHandlers = {
  "reports.getProfit": getProfit,
} satisfies RpcTable<RpcHandler>;
