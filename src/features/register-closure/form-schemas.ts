// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf, required, numberString } from "@/lib/validation";
import { salesAddUp } from "@/shared/rpc-schemas/registerClosures";
import { roundMoney } from "@/shared/rounding";

// Dialogs keep string form state (inputs are strings) and these schemas
// preprocess strings to numbers, so what useFormErrors' check returns is typed.
const closureArgs = argsOf("registerClosures.upsertRegisterClosure");
// Drawer variance at or above this asks the owner for a note (industry
// convention: a discrepancy over ~1 unit demands a re-count or a reason).
// The window's rule only: an agent or an import may record a closure without one.
const CASH_VARIANCE_NOTE_THRESHOLD = 1;
const closureAmount = (field: typeof closureArgs.shape.cashSales) => numberString(required(field, "Amount is required"));
export const registerClosureSchema = closureArgs
  .pick({ date: true, notes: true })
  .extend({
    locationId: required(closureArgs.shape.locationId, "Location is required"),
    openingCash: numberString(closureArgs.shape.openingCash),
    cashSales: closureAmount(closureArgs.shape.cashSales),
    cardSales: closureAmount(closureArgs.shape.cardSales),
    totalSales: closureAmount(closureArgs.shape.totalSales),
    closingCash: closureAmount(closureArgs.shape.closingCash),
  })
  .refine(...salesAddUp)
  .refine(
    (c) => Math.abs(roundMoney(c.closingCash - ((c.openingCash ?? 0) + c.cashSales))) < CASH_VARIANCE_NOTE_THRESHOLD || Boolean(c.notes?.trim()),
    { message: "Add a note explaining the cash drawer difference", path: ["notes"] },
  );
