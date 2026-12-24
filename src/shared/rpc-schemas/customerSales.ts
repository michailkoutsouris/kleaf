// Types and bounds only; the handler keeps its own catalog-item availability
// checks, price/discount/line-total validation, quantity clamping, and stock-
// availability errors.
import { calendarDate, deleteArgs, discountWithinLine, idArg, lineQuantity, linePrice, lineText, money, mutationBase, notesText, optionalIdArg, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { PAYMENT_STATUSES, PAYMENT_METHODS } from "../vocabularies";
import { deletePaymentArgs, recordPaymentArgs } from "./payments";
import type { RpcTable } from "../rpc-catalogue";
import { TRACKING_CODE_MAX } from "../field-limits";

/** What a sale line's figures are refused with. */
export const SALE_LINE_REFUSED = {
  quantity: "Quantity must be greater than zero",
  unitPrice: "Unit price must be valid",
  discountAmount: "Discount must be zero or positive",
};

/** A line sells a catalog item; only a stored line that has none (a rental's, a vehicle's) may go on without one. */
export const lineSellsAnItem: [(line: { id?: string | null; catalogItemId?: string | null }) => boolean, { message: string; path: string[] }] = [
  (line) => Boolean(line.catalogItemId || line.id),
  { message: "Select a catalog item", path: ["catalogItemId"] },
];

// The serials or lots that left or came back with a line, of the tracked items it takes.
const units = {
  serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
  lots: z
    .array(z.object({ lotNumber: z.string().min(1).max(TRACKING_CODE_MAX), quantity: z.number() }))
    .max(500)
    .optional()
    .nullable(),
};

// What a line is sold for: left without a quantity it sells one, without a price at the catalog price.
export const saleLineFigures = {
  quantity: lineQuantity.optional().nullable(),
  unitPrice: linePrice.optional().nullable(),
  discountAmount: z.number({ invalid_type_error: SALE_LINE_REFUSED.discountAmount }).min(0, SALE_LINE_REFUSED.discountAmount).max(MONEY_MAX).optional().nullable(),
  taxGroupId,
  notes: lineText.notes.optional().nullable(),
};

export const saleItem = z
  .object({
    id: optionalIdArg,
    catalogItemId: optionalIdArg.describe("string (needed, but for a stored line that has none)"),
    ...saleLineFigures,
    ...units,
  })
  .refine(...lineSellsAnItem)
  .refine(...discountWithinLine);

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
    items: z.array(saleItem).min(1, "Add at least one product or service").max(1000),
  });

/** What came back of the sale `id`: `lines` name its lines by their ids. */
const recordReturn = z
  .object({
    ...mutationBase,
    id: idArg,
    date: calendarDate,
    lines: z
      .array(z.object({
        id: idArg,
        quantity: lineQuantity,
        damaged: z.boolean().optional(),
        ...units,
        // The same for each stock item of the line by itself: two in one bundle can share a number.
        items: z.array(z.object({ itemId: idArg, ...units })).max(100).optional().nullable(),
      }))
      .min(1, "Choose what came back")
      .max(1000),
    // How the money is paid back, when any is; left out, as the sale was paid.
    refundMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    notes: notesText.optional().nullable(),
  });

export const customerSalesSchemas = {
  // One customer's sales, or every sale when no customer is named.
  "customerSales.listCustomerSales": z.object({ customerId: optionalIdArg }),
  "customerSales.upsertCustomerSale": upsertCustomerSale,
  "customerSales.recordPayment": recordPaymentArgs,
  "customerSales.deletePayment": deletePaymentArgs,
  "customerSales.getReturnOptions": z.object({ id: idArg }),
  "customerSales.recordReturn": recordReturn,
  "customerSales.deleteReturn": z.object({ ...mutationBase, id: idArg, returnId: idArg }),
  "customerSales.deleteCustomerSale": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
