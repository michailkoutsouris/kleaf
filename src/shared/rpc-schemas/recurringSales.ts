import { calendarDate, deleteArgs, discountWithinLine, idArg, mutationBase, noArgs, notesText, optionalIdArg, pickedId, recurrenceArg, z } from "./common";
import { saleLineFigures } from "./customerSales";
import type { RpcTable } from "../rpc-catalogue";
import { PAYMENT_METHODS } from "../vocabularies";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    // Its sales are unpaid, so somebody has to owe them.
    customerId: pickedId("Customer is required"),
    items: z
      .array(z.object({
        catalogItemId: pickedId("Select a catalog item"),
        ...saleLineFigures,
        // Whether the unitPrice sent has its tax in it; left out, as the customer's prices are today.
        pricesIncludeTax: z.boolean().optional(),
      }).refine(...discountWithinLine))
      .min(1, "Add at least one product or service")
      .max(1000),
    paymentMethod: z.enum(PAYMENT_METHODS.values),
    recurrence: recurrenceArg.omit({ weekdays: true }).optional(),
    nextDueDate: calendarDate,
    isActive: z.boolean().optional(),
    notes: notesText.optional().nullable(),
  });

export const recurringSalesSchemas = {
  "recurringSales.getRecurringSale": z.object({ id: idArg }),
  "recurringSales.listRecurringSales": noArgs,
  "recurringSales.upsertRecurringSale": upsert,
  "recurringSales.deleteRecurringSale": deleteArgs,
  "recurringSales.generateSale": z
    .object({ ...mutationBase, id: idArg }),
} satisfies RpcTable<z.ZodTypeAny>;
