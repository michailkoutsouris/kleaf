// Types and bounds only; the handler keeps its own catalog-item availability
// checks, price/discount/line-total validation, quantity clamping, and stock-
// availability errors.
import { calendarDate, deleteArgs, idArg, lineText, money, mutationBase, noArgs, notesText, optionalIdArg, quantity, taxGroupId, z } from "./common";
import { PAYMENT_STATUSES, PAYMENT_METHODS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { TRACKING_CODE_MAX } from "../../../src/shared/field-limits";

const saleItem = z
  .object({
    id: optionalIdArg,
    catalogItemId: idArg,
    quantity: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
    // The serials or lots the line takes of the one tracked item it sells.
    serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
    lots: z
      .array(z.object({ lotNumber: z.string().min(1).max(TRACKING_CODE_MAX), quantity: z.number() }).passthrough())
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
    date: calendarDate,
    paymentMethod: z.enum(PAYMENT_METHODS.values),
    paymentStatus: z.enum(PAYMENT_STATUSES.values).optional(),
    paidAmount: money.optional(),
    notes: notesText.optional().nullable(),
    items: z.array(saleItem).min(1).max(1000),
  })
  .passthrough();

export const customerSalesSchemas = {
  "customerSales.listCustomerSales": noArgs,
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.deleteCustomerSale": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
