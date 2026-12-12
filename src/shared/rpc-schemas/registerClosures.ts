// Types and bounds only; the handler keeps its own duplicate-date guard and
// money rounding (missing amounts default 0).
import { amount, calendarDate, deleteArgs, mutationBase, noArgs, notesText, optionalIdArg, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { roundMoney } from "../rounding";

type ClosureFigures = {
  openingCash?: number | null;
  cashSales?: number | null;
  cardSales?: number | null;
  totalSales?: number | null;
  closingCash?: number | null;
};

/** A closure's total is its cash plus card sales (an amount left out counts as none). */
export const salesAddUp: [(closure: ClosureFigures) => boolean, { message: string; path: string[] }] = [
  (c) => Math.abs(roundMoney((c.cashSales ?? 0) + (c.cardSales ?? 0) - (c.totalSales ?? 0))) < 0.01,
  { message: "Total sales must equal cash sales plus card sales", path: ["totalSales"] },
];

const upsertRegisterClosure = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    // Handler's own `!date` check runs after String(args.date), which would
    // let undefined slip through as the literal "undefined" — require here.
    date: calendarDate,
    cashSales: amount.optional().nullable(),
    cardSales: amount.optional().nullable(),
    totalSales: amount.optional().nullable(),
    closingCash: amount.optional().nullable(),
    openingCash: amount.optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough()
  .refine(...salesAddUp);

export const registerClosuresSchemas = {
  "registerClosures.listRegisterClosures": noArgs,
  "registerClosures.upsertRegisterClosure": upsertRegisterClosure,
  "registerClosures.deleteRegisterClosure": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
