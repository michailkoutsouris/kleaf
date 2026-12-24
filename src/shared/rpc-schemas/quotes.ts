import { LANGUAGE_CODES } from "../i18n-core";
import { calendarDate, deleteArgs, idArg, lineText, money, mutationBase, noArgs, notesText, optionalIdArg, lineQuantity, taxGroupId, pickedId, linePrice, z } from "./common";
import { QUOTE_STATUSES, PAYMENT_METHODS } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { CURRENCY_MAX } from "../field-limits";

export const quoteLine = z
  .object({
    id: optionalIdArg,
    catalogItemId: pickedId("Select a catalog item"), // conversion needs a catalog link
    name: lineText.description.optional().nullable(),
    quantity: lineQuantity,
    unitPrice: linePrice.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  });

export const quotesSchemas = {
  "quotes.listQuotes": noArgs,
  "quotes.getQuote": z.object({ id: optionalIdArg }),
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
      items: z.array(quoteLine).min(1, "Add at least one product or service").max(1000),
    }),
  "quotes.updateQuoteStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(QUOTE_STATUSES.values) }),
  "quotes.deleteQuote": deleteArgs,
  "quotes.convertToSale": z
    .object({
      ...mutationBase,
      id: idArg,
      saleDate: calendarDate.optional().nullable(),
      paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    }),
} satisfies RpcTable<z.ZodTypeAny>;
