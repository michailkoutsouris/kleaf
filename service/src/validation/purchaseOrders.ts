// Argument schemas for service/src/routes/purchaseOrders.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handlers keep
// their own required-field errors (supplier, items/subtotal, order lookup).
import {
  dateString,
  idArg,
  pageSize,
  lineText,
  notesText,
  money,
  percent,
  mutationBase,
  optionalIdArg,
  quantity,
  shortText,
  taxGroupId,
  z,
} from "./common";
import { PAYMENT_METHODS, PAYMENT_STATUSES, PURCHASE_ORDER_KINDS, PURCHASE_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { CURRENCY_MAX, PURCHASE_ORDER_MAX } from "../../../src/shared/field-limits";

const status = z.enum(PURCHASE_ORDER_STATUSES.values).optional().nullable();

const listPurchaseOrders = z
  .object({
    q: shortText.optional().nullable(),
    limit: pageSize(500),
    supplierId: optionalIdArg,
    status,
    from: dateString.optional().nullable(),
    to: dateString.optional().nullable(),
  })
  .passthrough();

const orderLineItem = z
  .object({
    id: optionalIdArg,
    itemId: idArg, // handler 404s on unknown inventory items
    description: lineText.description.optional().nullable(),
    quantityOrdered: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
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
    orderDate: dateString.optional().nullable(),
    expectedDate: dateString.optional().nullable(),
    notes: notesText.optional().nullable(),
    internalNotes: notesText.optional().nullable(),
    paymentStatus: z.enum(PAYMENT_STATUSES.values).optional().nullable(),
    paymentMethod: z.enum(PAYMENT_METHODS.values).optional().nullable(),
    paymentReference: shortText.optional().nullable(),
    shippingAddress: z.string().max(PURCHASE_ORDER_MAX.shippingAddress).optional().nullable(),
    shippingCost: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    paidAmount: money.optional().nullable(),
    currency: z.string().max(CURRENCY_MAX).optional().nullable(),
  })
  .passthrough();

const receiveItem = z
  .object({
    orderItemId: idArg, // handler 404s when it can't match the order line
    quantityReceived: quantity.optional().nullable(),
    receiptItemId: optionalIdArg,
    // Unit tracking (strict): serial numbers / lot allocations for tracked items.
    serials: z.array(z.string().max(120)).max(2000).optional().nullable(),
    lots: z
      .array(
        z.object({
          lotNumber: z.string().min(1).max(120),
          quantity: z.number(),
          expiryDate: dateString.optional().nullable(),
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
  "purchaseOrders.deletePurchaseOrder": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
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
