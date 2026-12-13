// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, formObject, required, requiredDate, numberString, currencyCodeSchema } from "@/lib/validation";
import { orderLineItem, receiveItem } from "@/shared/rpc-schemas/purchaseOrders";

const purchaseOrderArgs = argsOf("purchaseOrders.upsertPurchaseOrder");
const orderLineForm = formObject(orderLineItem);
export const purchaseOrderSchema = purchaseOrderArgs
  .pick({ status: true, paymentMethod: true, shippingAddress: true, notes: true, internalNotes: true })
  .extend({
    supplierId: required(purchaseOrderArgs.shape.supplierId, "Please select a supplier"),
    orderDate: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Invalid date format"),
    expectedDate: purchaseOrderArgs.shape.expectedDate,
    shippingCost: purchaseOrderArgs.shape.shippingCost.unwrap(),
    discountAmount: purchaseOrderArgs.shape.discountAmount.unwrap(),
    currency: currencyCodeSchema,
    paymentStatus: purchaseOrderArgs.shape.paymentStatus.unwrap(),
    items: z
      .array(
        orderLineForm
          .pick({ itemId: true, description: true, taxGroupId: true, notes: true })
          .extend({
            quantityOrdered: orderLineForm.shape.quantityOrdered.unwrap(),
            unitPrice: orderLineForm.shape.unitPrice.unwrap(),
            discountPercent: orderLineForm.shape.discountPercent.unwrap(),
          }),
      )
      .min(1, "Please add at least one item"),
  });

const receiveItemForm = formObject(receiveItem);
export const purchaseOrderReceiptSchema = z.object({
  receiptNotes: argsOf("purchaseOrders.receivePurchaseOrder").shape.notes,
  items: z
    .array(receiveItemForm.pick({ orderItemId: true, notes: true }).extend({ quantityReceived: receiveItemForm.shape.quantityReceived.unwrap() }))
    .min(1, "Please enter quantities to receive"),
});

/** A bill's header (an expense: a purchase order whose subtotal is its amount); its payment is saved from its own sidecar. */
export const billSchema = z.object({
  supplierId: required(purchaseOrderArgs.shape.supplierId, "Supplier is required"),
  date: requiredDate(purchaseOrderArgs.shape.orderDate.unwrap(), "Expense date is required"),
  amount: numberString(required(purchaseOrderArgs.shape.subtotal, "Amount is required")),
});

/** A recurring expense. */
const recurringExpenseArgs = argsOf("recurringExpenses.upsertRecurringExpense");
export const recurringExpenseSchema = recurringExpenseArgs.pick({ name: true }).extend({
  amount: numberString(required(recurringExpenseArgs.shape.amount, "Amount is required")),
  nextDueDate: requiredDate(recurringExpenseArgs.shape.nextDueDate, "Next due date is required"),
});
