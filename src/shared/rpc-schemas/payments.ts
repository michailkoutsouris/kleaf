// The arguments of a payment of a sale, or of an order or expense (service/src/local/payments.ts):
// the same for both, each under its own module so that an agent's grant covers the ones of its areas.
import { calendarDate, expenseAmount, idArg, mutationBase, notesText, optionalIdArg, shortText, z } from "./common";
import { PAYMENT_METHODS } from "../vocabularies";

/** A new payment of the record `id`, or a change of the one `paymentId` names. */
export const recordPaymentArgs = z
  .object({
    ...mutationBase,
    id: idArg,
    paymentId: optionalIdArg,
    date: calendarDate,
    amount: expenseAmount,
    paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    reference: shortText.optional().nullable(),
    notes: notesText.optional().nullable(),
  });

export const deletePaymentArgs = z.object({ ...mutationBase, id: idArg, paymentId: idArg });
