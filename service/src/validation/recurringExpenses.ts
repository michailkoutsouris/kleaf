import { idArg, optionalIdArg, mutationBase, money, calendarDate, shortText, longText, noArgs, z } from "./common";
import { RECURRING_EXPENSE_CADENCES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: shortText.trim().min(1, "Name is required"),
    supplierId: shortText.optional().nullable(),
    amount: money,
    cadence: z.enum(RECURRING_EXPENSE_CADENCES.values).optional(),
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
