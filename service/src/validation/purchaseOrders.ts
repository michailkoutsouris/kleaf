// Argument schemas for service/src/routes/purchaseOrders.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handlers keep
// their own required-field errors (supplier, items/subtotal, order lookup).
import {
  dateString,
  idArg,
  listLimit,
  longText,
  mediumText,
  money,
  mutationBase,
  noArgs,
  optionalIdArg,
  quantity,
  shortText,
  taxGroupId,
  z,
} from "./common";
import { PAYMENT_STATUSES, PURCHASE_ORDER_STATUSES } from "../../../src/shared/vocabularies";

const status = z.enum(PURCHASE_ORDER_STATUSES.values).optional().nullable();

const listPurchaseOrders = z
  .object({
    q: shortText.optional().nullable(),
    limit: listLimit,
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
    description: mediumText.optional().nullable(),
    quantityOrdered: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
    discountPercent: money.optional().nullable(),
    taxGroupId,
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

const upsertPurchaseOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    // Required only on create-without-id; the handler raises its own 400.
    supplierId: optionalIdArg,
    items: z.array(orderLineItem).max(1000).optional().nullable(),
    subtotal: money.optional().nullable(), // header-only bill path
    status,
    orderDate: dateString.optional().nullable(),
    expectedDate: dateString.optional().nullable(),
    notes: longText.optional().nullable(),
    internalNotes: longText.optional().nullable(),
    paymentStatus: z.enum(PAYMENT_STATUSES.values).optional().nullable(),
    paymentMethod: z.string().max(50).optional().nullable(),
    paymentReference: shortText.optional().nullable(),
    shippingAddress: shortText.optional().nullable(),
    shippingCost: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    paidAmount: money.optional().nullable(),
    currency: z.string().max(16).optional().nullable(),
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
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

const receivePurchaseOrder = z
  .object({
    ...mutationBase,
    id: idArg,
    receiptId: optionalIdArg,
    notes: mediumText.optional().nullable(),
    items: z.array(receiveItem).max(1000).optional().nullable(),
  })
  .passthrough();

const upsertCoreSupplierOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    supplierId: idArg, // both create and update paths 404 without it
    amount: money.optional().nullable(),
    // The expense's payment status; none is unpaid.
    status: z.enum(PAYMENT_STATUSES.values).optional().nullable(),
    paidAmount: money.optional().nullable(),
    // Written verbatim as orderDate — a missing value would persist "undefined".
    date: z.string().min(1).max(64),
  })
  .passthrough();

export const purchaseOrdersSchemas: Record<string, z.ZodTypeAny> = {
  "purchaseOrders.listPurchaseOrders": listPurchaseOrders,
  // Delegates to listPurchaseOrders — same argument surface.
  "purchaseOrders.listPurchaseOrdersPage": listPurchaseOrders,
  "purchaseOrders.getPurchaseOrder": z.object({ id: optionalIdArg }).passthrough(),
  "purchaseOrders.listCoreSupplierOrders": noArgs,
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
  "purchaseOrders.upsertCoreSupplierOrder": upsertCoreSupplierOrder,
  // Replenishment: optional item scope + location; server finds low-stock.
  "purchaseOrders.createReplenishmentDraft": z
    .object({
      ...mutationBase,
      itemIds: z.array(idArg).max(1000).optional().nullable(),
      locationId: optionalIdArg,
      currency: z.string().max(16).optional().nullable(),
    })
    .passthrough(),
};
