import { LANGUAGE_CODES } from "../i18n-core";
import { calendarDate, deleteArgs, idArg, lineText, money, mutationBase, noArgs, notesText, optionalIdArg, quantity, taxGroupId, pickedId, linePrice, z } from "./common";
import { QUOTE_STATUSES, PAYMENT_METHODS } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { CURRENCY_MAX } from "../field-limits";

export const quoteLine = z
  .object({
    id: optionalIdArg,
    catalogItemId: pickedId("Select a catalog item"), // conversion needs a catalog link
    name: lineText.description.optional().nullable(),
    quantity,
    unitPrice: linePrice.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  })
  .passthrough();

export const quotesSchemas = {
  "quotes.listQuotes": noArgs,
  "quotes.getQuote": z.object({ id: optionalIdArg }).passthrough(),
  "quotes.upsertQuote": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      customerId: optionalIdArg,
      issueDate: calendarDate.optional().nullable(),
      validUntil: calendarDate.optional().nullable(),
      currency: z.string().max(CURRENCY_MAX).optional().nullable(),
      // The language the quote is written in; left out keeps it (the business document language for a new one).
      language: z.enum(LANGUAGE_CODES).optional().nullable(),
      notes: notesText.optional().nullable(),
      items: z.array(quoteLine).max(1000).optional().nullable(),
    })
    .passthrough(),
  "quotes.updateQuoteStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(QUOTE_STATUSES.values) })
    .passthrough(),
  "quotes.deleteQuote": deleteArgs,
  "quotes.convertToSale": z
    .object({
      ...mutationBase,
      id: idArg,
      saleDate: calendarDate.optional().nullable(),
      paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
