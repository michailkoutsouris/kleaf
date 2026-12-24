// Types and bounds only; the handler keeps its own duplicate-date guard and
// money rounding (missing amounts default 0).
import { amount, calendarDate, deleteArgs, money, mutationBase, noArgs, notesText, optionalIdArg, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { MAX_CURRENCY_DECIMALS } from "../currency";
import { roundTo } from "../rounding";

type ClosureFigures = {
  openingCash?: number | null;
  cashSales?: number | null;
  cardSales?: number | null;
  totalSales?: number | null;
  closingCash?: number | null;
};

/** A closure's total is its cash plus card sales (an amount left out counts as none). */
export const salesAddUp: [(closure: ClosureFigures) => boolean, { message: string; path: string[] }] = [
  (c) => Math.abs(roundTo((c.cashSales ?? 0) + (c.cardSales ?? 0) - (c.totalSales ?? 0), MAX_CURRENCY_DECIMALS)) < 10 ** -MAX_CURRENCY_DECIMALS,
  { message: "Total takings must equal cash takings plus card takings", path: ["totalSales"] },
];

const upsertRegisterClosure = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    // Handler's own `!date` check runs after String(args.date), which would
    // let undefined slip through as the literal "undefined" — require here.
    date: calendarDate,
    // Below zero on a day that paid back more than it took in.
    cashSales: money.optional().nullable(),
    cardSales: money.optional().nullable(),
    totalSales: money.optional().nullable(),
    closingCash: amount.optional().nullable(),
    openingCash: amount.optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .refine(...salesAddUp);

export const registerClosuresSchemas = {
  "registerClosures.listRegisterClosures": noArgs,
  "registerClosures.upsertRegisterClosure": upsertRegisterClosure,
  "registerClosures.deleteRegisterClosure": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
