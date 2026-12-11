// Argument schemas for service/src/routes/customerSales.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handler keeps
// its own catalog-item availability checks, price/discount/line-total
// validation, quantity clamping, and stock-availability errors.
import {
  dateString,
  idArg,
  mediumText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  z,
} from "./common";
import { PAYMENT_STATUSES, SALE_PAYMENT_METHODS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const saleItem = z
  .object({
    id: optionalIdArg,
    catalogItemId: idArg,
    quantity: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    notes: mediumText.optional().nullable(),
    // The serials or lots the line takes of the one tracked item it sells.
    serials: z.array(z.string().max(120)).max(2000).optional().nullable(),
    lots: z
      .array(z.object({ lotNumber: z.string().min(1).max(120), quantity: z.number() }).passthrough())
      .max(500)
      .optional()
      .nullable(),
    // Idempotency hints for stock impact/movement rows.
    stockImpactId: optionalIdArg,
    stockMovementId: optionalIdArg,
    stockReversalMovementId: optionalIdArg,
  })
  .passthrough();

const upsertCustomerSale = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    customerId: optionalIdArg,
    // Handler does String(args.date) with no missing-value guard — a missing
    // date would persist the literal "undefined", so require it here.
    date: dateString.min(1),
    paymentMethod: z.enum(SALE_PAYMENT_METHODS.values),
    paymentStatus: z.enum(PAYMENT_STATUSES.values).optional(),
    paidAmount: money.optional(),
    notes: mediumText.optional().nullable(),
    items: z.array(saleItem).min(1).max(1000),
  })
  .passthrough();

export const customerSalesSchemas = {
  "customerSales.listCustomerSales": noArgs,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.deleteCustomerSale": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
