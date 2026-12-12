// Types and bounds only; the handler keeps its own errors
// (vehicle/customer/product/inventory lookup, invoiced-state guards, stock
// checks) and status-value semantics.
import { calendarDate, deleteArgs, idArg, lineText, money, mutationBase, notesText, optionalIdArg, quantity, taxGroupId, z } from "./common";
import { REPAIR_ORDER_LINE_TYPES, REPAIR_ORDER_STATUSES } from "../../../src/shared/vocabularies";
import type { RpcTable } from "../routes/types";
import { REPAIR_ORDER_MAX, TRACKING_CODE_MAX } from "../../../src/shared/field-limits";

const repairOrderLineItem = z
  .object({
    id: optionalIdArg,
    lineType: z.enum(REPAIR_ORDER_LINE_TYPES.values),
    productServiceId: optionalIdArg,
    inventoryItemId: optionalIdArg,
    description: lineText.description.optional().nullable(),
    quantity: quantity.optional().nullable(),
    unitPrice: money.optional().nullable(),
    discountAmount: money.optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  })
  .passthrough();

const upsertRepairOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: idArg,
    customerId: optionalIdArg,
    status: z.enum(REPAIR_ORDER_STATUSES.values).optional().nullable(),
    openedAt: calendarDate.optional().nullable(),
    mileageAtService: quantity.optional().nullable(),
    complaint: z.string().max(REPAIR_ORDER_MAX.complaint).optional().nullable(),
    diagnosis: z.string().max(REPAIR_ORDER_MAX.diagnosis).optional().nullable(),
    recommendation: z.string().max(REPAIR_ORDER_MAX.recommendation).optional().nullable(),
    technicianId: optionalIdArg,
    serialNumber: z.string().max(TRACKING_CODE_MAX).optional().nullable(),
    isWarrantyWork: z.boolean().optional(),
    notes: notesText.optional().nullable(),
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

export const repairOrdersSchemas = {
  "repairOrders.listRepairOrders": z
    .object({ status: z.enum(REPAIR_ORDER_STATUSES.values).optional().nullable() })
    .passthrough(),
  "repairOrders.getRepairOrder": z.object({ id: optionalIdArg }).passthrough(),
  "repairOrders.upsertRepairOrder": upsertRepairOrder,
  "repairOrders.deleteRepairOrder": deleteArgs,
  "repairOrders.updateRepairOrderStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(REPAIR_ORDER_STATUSES.values) })
    .passthrough(),
  "repairOrders.completeRepairOrder": z
    .object({
      ...mutationBase,
      id: idArg,
      stockMovements: z.array(stockMovementRef).max(1000).optional().nullable(),
    })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
