// Types and bounds only; the handlers keep their own required-field errors
// (supplier, items/subtotal, order lookup).
import { amount, calendarDate, expenseAmount, deleteArgs, idArg, lineQuantity, lineText, money, mutationBase, notesText, optionalIdArg, pageSize, percent, shortText, taxGroupId, linePrice, z } from "./common";
import { PAYMENT_METHODS, PAYMENT_STATUSES, PURCHASE_ORDER_KINDS, PURCHASE_ORDER_STATUSES } from "../vocabularies";
import { deletePaymentArgs, recordPaymentArgs } from "./payments";
import type { RpcTable } from "../rpc-catalogue";
import { CURRENCY_MAX, PURCHASE_ORDER_MAX, TRACKING_CODE_MAX, LIST_MAX } from "../field-limits";

const status = z.enum(PURCHASE_ORDER_STATUSES.values).optional().nullable();

const listPurchaseOrders = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(LIST_MAX.purchaseOrders),
    supplierId: optionalIdArg,
    status,
    from: calendarDate.optional().nullable(),
    to: calendarDate.optional().nullable(),
  });

export const orderLineItem = z
  .object({
    id: optionalIdArg,
    itemId: idArg, // handler 404s on unknown inventory items
    description: lineText.description.optional().nullable(),
    quantityOrdered: lineQuantity.optional().nullable(),
    unitPrice: linePrice.optional().nullable(),
    discountPercent: percent.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  });

const upsertPurchaseOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    // Required only on create-without-id; the handler raises its own 400.
    supplierId: optionalIdArg,
    // Read on create only: an order takes lines, an expense its amount as the subtotal.
    kind: z.enum(PURCHASE_ORDER_KINDS.values).optional(),
    items: z.array(orderLineItem).max(1000).optional().nullable(),
    subtotal: expenseAmount.optional().nullable(),
    status,
    orderDate: calendarDate.optional().nullable(),
    expectedDate: calendarDate.optional().nullable(),
    dueDate: calendarDate.optional().nullable(),
    notes: notesText.optional().nullable(),
    internalNotes: notesText.optional().nullable(),
    paymentStatus: z.enum(PAYMENT_STATUSES.values).optional().nullable(),
    paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    paymentReference: shortText.optional().nullable(),
    shippingAddress: z.string().trim().max(PURCHASE_ORDER_MAX.shippingAddress).optional().nullable(),
    shippingCost: amount.optional().nullable(),
    discountAmount: amount.optional().nullable(),
    paidAmount: money.optional().nullable(),
    currency: z.string().trim().max(CURRENCY_MAX).optional().nullable(),
  });

export const receiveItem = z
  .object({
    orderItemId: idArg, // handler 404s when it can't match the order line
    quantityReceived: lineQuantity,
    // Unit tracking (strict): serial numbers / lot allocations for tracked items.
    serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(TRACKING_CODE_MAX),
          quantity: z.number(),
          expiryDate: calendarDate.optional().nullable(),
        }),
      )
      .max(500)
      .optional()
      .nullable(),
    notes: lineText.notes.optional().nullable(),
  });

const receivePurchaseOrder = z
  .object({
    ...mutationBase,
    id: idArg,
    notes: notesText.optional().nullable(),
    items: z.array(receiveItem).min(1, "At least one receipt item is required").max(1000),
  });

export const purchaseOrdersSchemas = {
  "purchaseOrders.listPurchaseOrders": listPurchaseOrders,
  "purchaseOrders.getPurchaseOrder": z.object({ id: idArg }),
  "purchaseOrders.upsertPurchaseOrder": upsertPurchaseOrder,
  "purchaseOrders.updatePurchaseOrderStatus": z
    .object({
      ...mutationBase,
      id: idArg,
      // Written verbatim via String(args.status) — require a real value.
      status: z.enum(PURCHASE_ORDER_STATUSES.values),
    }),
  "purchaseOrders.approvePurchaseOrder": z.object({ ...mutationBase, id: idArg }),
  "purchaseOrders.receivePurchaseOrder": receivePurchaseOrder,
  "purchaseOrders.recordPayment": recordPaymentArgs,
  "purchaseOrders.deletePayment": deletePaymentArgs,
  "purchaseOrders.deletePurchaseOrder": deleteArgs,
  // Replenishment: optional item scope + location; server finds low-stock.
  "purchaseOrders.createReplenishmentDraft": z
    .object({
      ...mutationBase,
      itemIds: z.array(idArg).max(1000).optional().nullable(),
      locationId: optionalIdArg,
      currency: z.string().max(CURRENCY_MAX).optional().nullable(),
    }),
} satisfies RpcTable<z.ZodTypeAny>;
