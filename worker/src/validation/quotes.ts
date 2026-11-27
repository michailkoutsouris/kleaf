// Argument schemas for worker/src/routes/quotes.ts.
import { DOCUMENT_LANGUAGES } from "../../../src/shared/document-wording";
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

const quoteLine = z
  .object({
    id: optionalIdArg,
    catalogItemId: idArg, // conversion needs a catalog link
    name: z.string().max(300).optional().nullable(),
    quantity,
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // a tax group from settings; none follows the defaults
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

export const quotesSchemas: Record<string, z.ZodTypeAny> = {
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
      language: z.enum(DOCUMENT_LANGUAGES).optional().nullable(),
      notes: mediumText.optional().nullable(),
      items: z.array(quoteLine).max(1000).optional().nullable(),
    })
    .passthrough(),
  "quotes.updateQuoteStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(["draft", "sent", "declined"]) })
    .passthrough(),
  "quotes.deleteQuote": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "quotes.convertToSale": z
    .object({
      ...mutationBase,
      id: idArg,
      saleDate: dateString.optional().nullable(),
      paymentMethod: z.string().max(50).optional().nullable(),
    })
    .passthrough(),
};
