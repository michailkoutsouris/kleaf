// Argument schemas for worker/src/routes/repairOrders.ts — derived from every
// `args.*` (and line-item `item.*` / `m.*`) read in the handlers. Types/bounds
// only; the handler keeps its own errors (vehicle/customer/product/inventory
// lookup, invoiced-state guards, stock checks) and status-value semantics.
import {
  idArg,
  longText,
  mediumText,
  mutationBase,
  money,
  dateString,
  optionalIdArg,
  quantity,
  shortText,
  z,
} from "./common";

const repairOrderLineItem = z
  .object({
    id: optionalIdArg,
    lineType: z.string().min(1).max(50),
    productServiceId: optionalIdArg,
    inventoryItemId: optionalIdArg,
    description: mediumText.optional().nullable(),
    quantity: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId: z.string().max(64).optional().nullable(), // a tax group from settings; none follows the defaults
    notes: mediumText.optional().nullable(),
  })
  .passthrough();

const upsertRepairOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: idArg,
    customerId: optionalIdArg,
    status: z.string().max(50).optional().nullable(),
    openedAt: dateString.optional().nullable(),
    mileageAtService: quantity.optional().nullable(),
    complaint: longText.optional().nullable(),
    diagnosis: longText.optional().nullable(),
    recommendation: longText.optional().nullable(),
    technicianName: shortText.optional().nullable(),
    serialNumber: z.string().max(120).optional().nullable(),
    isWarrantyWork: z.boolean().optional(),
    notes: longText.optional().nullable(),
    discountAmount: money.optional().nullable(),
    items: z.array(repairOrderLineItem).max(1000).optional().nullable(),
  })
  .passthrough();

const stockMovementRef = z
  .object({
    repairOrderItemId: idArg,
    movementId: idArg,
  })
  .passthrough();

export const repairOrdersSchemas: Record<string, z.ZodTypeAny> = {
  "repairOrders.listRepairOrders": z
    .object({ status: z.string().max(50).optional().nullable() })
    .passthrough(),
  "repairOrders.getRepairOrder": z.object({ id: optionalIdArg }).passthrough(),
  "repairOrders.upsertRepairOrder": upsertRepairOrder,
  "repairOrders.deleteRepairOrder": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "repairOrders.updateRepairOrderStatus": z
    .object({ ...mutationBase, id: idArg, status: z.string().min(1).max(50) })
    .passthrough(),
  "repairOrders.completeRepairOrder": z
    .object({
      ...mutationBase,
      id: idArg,
      stockMovements: z.array(stockMovementRef).max(1000).optional().nullable(),
    })
    .passthrough(),
  "repairOrders.invoiceRepairOrder": z
    .object({
      ...mutationBase,
      id: idArg,
      saleDate: dateString.optional().nullable(),
      paymentMethod: z.string().min(1).max(100),
    })
    .passthrough(),
};
