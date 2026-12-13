import { calendarDate, deleteArgs, expenseAmount, idArg, longText, mutationBase, noArgs, optionalIdArg, recurrenceArg, shortText, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";
import { RECURRING_EXPENSE_NAME_MAX } from "../field-limits";

const upsert = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    name: z.string().max(RECURRING_EXPENSE_NAME_MAX).trim().min(1, "Name is required"),
    supplierId: shortText.optional().nullable(),
    amount: expenseAmount,
    recurrence: recurrenceArg.omit({ weekdays: true }).optional(),
    nextDueDate: calendarDate,
    isActive: z.boolean().optional(),
    notes: longText.optional().nullable(),
  });

export const recurringExpensesSchemas = {
  "recurringExpenses.getRecurringExpense": z.object({ id: idArg }),
  "recurringExpenses.listRecurringExpenses": noArgs,
  "recurringExpenses.upsertRecurringExpense": upsert,
  "recurringExpenses.deleteRecurringExpense": deleteArgs,
  "recurringExpenses.generateRecurringExpenseBill": z
    .object({ ...mutationBase, id: idArg, billId: shortText.optional() }),
} satisfies RpcTable<z.ZodTypeAny>;
