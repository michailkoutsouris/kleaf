// Types and bounds only; the handlers keep their own required-field errors
// (supplier, items/subtotal, order lookup).
import { amount, calendarDate, deleteArgs, idArg, lineText, money, mutationBase, notesText, optionalIdArg, pageSize, percent, shortText, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { PAYMENT_METHODS, PAYMENT_STATUSES, PURCHASE_ORDER_KINDS, PURCHASE_ORDER_STATUSES } from "../vocabularies";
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
  })
  .passthrough();

/** A quantity ordered or received: more than none, within an amount's bound. */
const lineQuantity = z.number().min(0.0001).max(MONEY_MAX);

export const orderLineItem = z
  .object({
    id: optionalIdArg,
    itemId: idArg, // handler 404s on unknown inventory items
    description: lineText.description.optional().nullable(),
    quantityOrdered: lineQuantity.optional().nullable(),
    unitPrice: amount.optional().nullable(),
    discountPercent: percent.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  })
  .passthrough();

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
    subtotal: money.optional().nullable(),
    status,
    orderDate: calendarDate.optional().nullable(),
    expectedDate: calendarDate.optional().nullable(),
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
  })
  .passthrough();

export const receiveItem = z
  .object({
    orderItemId: idArg, // handler 404s when it can't match the order line
    quantityReceived: lineQuantity.optional().nullable(),
    receiptItemId: optionalIdArg,
    // Unit tracking (strict): serial numbers / lot allocations for tracked items.
    serials: z.array(z.string().max(TRACKING_CODE_MAX)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(TRACKING_CODE_MAX),
          quantity: z.number(),
          expiryDate: calendarDate.optional().nullable(),
        }).passthrough(),
      )
      .max(500)
      .optional()
      .nullable(),
    notes: lineText.notes.optional().nullable(),
  })
  .passthrough();

const receivePurchaseOrder = z
  .object({
    ...mutationBase,
    id: idArg,
    receiptId: optionalIdArg,
    notes: notesText.optional().nullable(),
    items: z.array(receiveItem).max(1000).optional().nullable(),
  })
  .passthrough();

export const purchaseOrdersSchemas = {
  "purchaseOrders.listPurchaseOrders": listPurchaseOrders,
  "purchaseOrders.getPurchaseOrder": z.object({ id: optionalIdArg }).passthrough(),
  "purchaseOrders.upsertPurchaseOrder": upsertPurchaseOrder,
  "purchaseOrders.updatePurchaseOrderStatus": z
    .object({
      ...mutationBase,
      id: idArg,
      // Written verbatim via String(args.status) — require a real value.
      status: z.enum(PURCHASE_ORDER_STATUSES.values),
    })
    .passthrough(),
  "purchaseOrders.approvePurchaseOrder": z.object({ ...mutationBase, id: idArg }).passthrough(),
  "purchaseOrders.receivePurchaseOrder": receivePurchaseOrder,
  "purchaseOrders.deletePurchaseOrder": deleteArgs,
  // Replenishment: optional item scope + location; server finds low-stock.
  "purchaseOrders.createReplenishmentDraft": z
    .object({
      ...mutationBase,
      itemIds: z.array(idArg).max(1000).optional().nullable(),
      locationId: optionalIdArg,
      currency: z.string().max(CURRENCY_MAX).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
