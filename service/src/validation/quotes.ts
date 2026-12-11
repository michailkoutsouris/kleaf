// Argument schemas for service/src/routes/quotes.ts.
import { LANGUAGE_CODES } from "../../../src/shared/i18n-core";
import {
  dateString,
  idArg,
  mediumText,
  money,
  mutationBase,
  noArgs,
  notesText,
  optionalIdArg,
  quantity,
  taxGroupId,
  z,
} from "./common";
import { QUOTE_STATUSES, PAYMENT_METHODS } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const quoteLine = z
  .object({
    id: optionalIdArg,
    catalogItemId: idArg, // conversion needs a catalog link
    name: z.string().max(300).optional().nullable(),
    quantity,
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId,
    notes: mediumText.optional().nullable(),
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
      issueDate: dateString.optional().nullable(),
      validUntil: dateString.optional().nullable(),
      currency: z.string().max(16).optional().nullable(),
      // The language the quote is written in; left out keeps it (Greek for a new one).
      language: z.enum(LANGUAGE_CODES).optional().nullable(),
      notes: notesText.optional().nullable(),
      items: z.array(quoteLine).max(1000).optional().nullable(),
    })
    .passthrough(),
  "quotes.updateQuoteStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(QUOTE_STATUSES.values) })
    .passthrough(),
  "quotes.deleteQuote": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "quotes.convertToSale": z
    .object({
      ...mutationBase,
      id: idArg,
      saleDate: dateString.optional().nullable(),
      paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
