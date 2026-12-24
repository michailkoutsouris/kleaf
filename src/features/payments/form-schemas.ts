// The payment form's schema, picked from the RPC it saves through.
import { argsOf, numberString, required, requiredDate } from "@/lib/validation";

const paymentArgs = argsOf("customerSales.recordPayment");
export const paymentSchema = paymentArgs.pick({ paymentMethod: true, reference: true }).extend({
  date: requiredDate(paymentArgs.shape.date, "Payment date is required"),
  amount: numberString(required(paymentArgs.shape.amount.optional(), "Amount is required")),
});
