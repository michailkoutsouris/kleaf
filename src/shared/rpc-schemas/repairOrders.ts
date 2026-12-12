// Types and bounds only; the handler keeps its own errors
// (vehicle/customer/product/inventory lookup, invoiced-state guards, stock
// checks) and status-value semantics.
import { calendarDate, deleteArgs, discountWithinLine, idArg, lineText, mutationBase, notesText, optionalIdArg, taxGroupId, z } from "./common";
import { MONEY_MAX } from "../currency";
import { MILEAGE_MAX } from "../field-limits";
import { REPAIR_ORDER_LINE_TYPES, REPAIR_ORDER_STATUSES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { REPAIR_ORDER_MAX, TRACKING_CODE_MAX } from "../field-limits";

/** An order's most lines. */
export const REPAIR_ORDER_LINES_MAX = 200;

type RepairLine = { lineType: string; productServiceId?: string | null; inventoryItemId?: string | null; description?: string | null };

/** A labour line names a service or says what was done; a part line names an item or describes it. */
export const repairLineNamed: Array<[(line: RepairLine) => boolean, { message: string; path: string[] }]> = [
  [
    (line) => line.lineType !== "labor" || Boolean(line.productServiceId) || Boolean(line.description?.trim()),
    { message: "Labor lines need a service or description", path: ["productServiceId"] },
  ],
  [
    (line) => line.lineType !== "part" || Boolean(line.inventoryItemId) || Boolean(line.description?.trim()),
    { message: "Part lines need an inventory item or description", path: ["inventoryItemId"] },
  ],
];

export const repairOrderLineItem = z
  .object({
    id: optionalIdArg,
    lineType: z.enum(REPAIR_ORDER_LINE_TYPES.values),
    productServiceId: optionalIdArg,
    inventoryItemId: optionalIdArg,
    description: lineText.description.optional().nullable(),
    quantity: z.number().min(0.0001, "Quantity must be greater than 0").max(MONEY_MAX, "Quantity is too large").optional().nullable(),
    unitPrice: z.number().min(0, "Unit price cannot be negative").max(MONEY_MAX, "Unit price is too large").optional().nullable(),
    discountAmount: z.number().min(0, "Discount cannot be negative").max(MONEY_MAX, "Discount is too large").optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  })
  .passthrough()
  .refine(...discountWithinLine)
  .refine(...repairLineNamed[0])
  .refine(...repairLineNamed[1]);

const upsertRepairOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: z.string().min(1, "Vehicle is required").max(64),
    customerId: optionalIdArg,
    status: z.enum(REPAIR_ORDER_STATUSES.values).optional().nullable(),
    openedAt: calendarDate.optional().nullable(),
    mileageAtService: z.number().min(0, "Mileage cannot be negative").max(MILEAGE_MAX, "Mileage is too large").optional().nullable(),
    complaint: z.string().trim().max(REPAIR_ORDER_MAX.complaint).optional().nullable(),
    diagnosis: z.string().trim().max(REPAIR_ORDER_MAX.diagnosis).optional().nullable(),
    recommendation: z.string().trim().max(REPAIR_ORDER_MAX.recommendation).optional().nullable(),
    technicianId: optionalIdArg,
    serialNumber: z.string().max(TRACKING_CODE_MAX).optional().nullable(),
    isWarrantyWork: z.boolean().optional(),
    notes: notesText.optional().nullable(),
    discountAmount: z.number().min(0, "Discount cannot be negative").max(MONEY_MAX, "Discount is too large").optional().nullable(),
    items: z.array(repairOrderLineItem).max(REPAIR_ORDER_LINES_MAX).optional().nullable(),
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
