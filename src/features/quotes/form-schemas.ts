// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { formObject } from "@/lib/validation";
import { quoteLine } from "@/shared/rpc-schemas/quotes";

/**
 * A quote line that is complete: a quote needs one, and saves only those. A
 * line with nothing to sell or no price is the window's notion of incomplete;
 * an agent may still save one.
 */
const quoteLineForm = formObject(quoteLine);
const QUANTITY_REFUSED = "Quantity must be greater than zero";
const UNIT_PRICE_REFUSED = "Unit price must be valid";
export const quoteLineSchema = quoteLineForm.pick({ catalogItemId: true }).extend({
  quantity: z.number({ invalid_type_error: QUANTITY_REFUSED }).gt(0, QUANTITY_REFUSED).pipe(quoteLineForm.shape.quantity),
  unitPrice: z.number({ invalid_type_error: UNIT_PRICE_REFUSED }).min(0, UNIT_PRICE_REFUSED).pipe(quoteLineForm.shape.unitPrice.unwrap()),
});
