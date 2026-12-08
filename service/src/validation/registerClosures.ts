// Argument schemas for service/src/routes/registerClosures.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handler keeps
// its own duplicate-date guard and money rounding (missing amounts default 0).
import {
  dateString,
  idArg,
  mediumText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  z,
} from "./common";
import type { RpcTable } from "../routes/types";

const upsertRegisterClosure = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    // Handler's own `!date` check runs after String(args.date), which would
    // let undefined slip through as the literal "undefined" — require here.
    date: dateString.min(1),
    cashSales: money.optional().nullable(),
    cardSales: money.optional().nullable(),
    totalSales: money.optional().nullable(),
    closingCash: money.optional().nullable(),
    openingCash: money.optional().nullable(),
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

export const registerClosuresSchemas = {
  "registerClosures.listRegisterClosures": noArgs,
  "registerClosures.upsertRegisterClosure": upsertRegisterClosure,
  "registerClosures.deleteRegisterClosure": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
