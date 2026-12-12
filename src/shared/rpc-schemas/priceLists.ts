// Argument schemas for service/src/routes/priceLists.ts. The name is required
// here; the handler enforces referential checks (catalog items exist, tier
// uniqueness, delete blocked while assigned to customers).
import { deleteArgs, idArg, mutationBase, noArgs, notesText, optionalIdArg, quantity, linePrice, z } from "./common";
import { PRICE_LIST_MAX } from "../field-limits";
import type { RpcTable } from "../rpc-catalogue";

const tier = z
  .object({
    catalogItemId: idArg,
    minQuantity: quantity.optional(),
    unitPrice: linePrice,
  })
  .passthrough();

export const priceListsSchemas = {
  "priceLists.listPriceLists": noArgs,
  "priceLists.getResolvedPrices": z
    .object({
      customerId: optionalIdArg,
      lines: z
        .array(z.object({ catalogItemId: optionalIdArg, quantity: z.number().optional() }).passthrough())
        .max(1000),
    })
    .passthrough(),
  "priceLists.upsertPriceList": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      name: z.string().max(PRICE_LIST_MAX.name).trim().min(1, "Price list name is required"),
      adjustmentPercent: z.number().min(PRICE_LIST_MAX.adjustment.min).max(PRICE_LIST_MAX.adjustment.max).optional().nullable(),
      // Left out, a new list takes the business default and an edit keeps the list's.
      pricesIncludeTax: z.boolean().optional(),
      notes: notesText.optional().nullable(),
      items: z.array(tier).max(2000).optional().nullable(),
    })
    .passthrough(),
  "priceLists.deletePriceList": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
