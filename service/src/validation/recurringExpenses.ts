import { idArg, optionalIdArg, mutationBase, money, calendarDate, shortText, longText, noArgs, z } from "./common";
import type { RpcTable } from "../routes/types";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: shortText,
    supplierId: shortText.optional().nullable(),
    amount: money,
    cadence: z.enum(["weekly", "monthly", "quarterly", "yearly"]).optional(),
    nextDueDate: calendarDate,
    isActive: z.boolean().optional(),
    notes: longText.optional().nullable(),
  })
  .passthrough();

export const recurringExpensesSchemas = {
  "recurringExpenses.listRecurringExpenses": noArgs,
  "recurringExpenses.upsertRecurringExpense": upsert,
  "recurringExpenses.deleteRecurringExpense": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "recurringExpenses.generateRecurringExpenseBill": z
    .object({ ...mutationBase, id: idArg, billId: shortText.optional() })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
