// Types and bounds only; the handler keeps its own errors
// (vehicle/customer/product/inventory lookup, invoiced-state guards, stock
// checks) and status-value semantics.
import { calendarDate, deleteArgs, discountWithinLine, idArg, inOrder, lineQuantity, lineText, mutationBase, notesText, optionalIdArg, taxGroupId, pickedId, linePrice, z } from "./common";
import { MONEY_MAX } from "../currency";
import { MILEAGE_MAX } from "../field-limits";
import { REPAIR_ORDER_LINE_TYPES, REPAIR_ORDER_STATUSES } from "../vocabularies";
import type { RpcTable } from "../rpc-catalogue";
import { JOB_HOURS, REPAIR_ORDER_MAX, TRACKING_CODE_MAX } from "../field-limits";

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
    quantity: lineQuantity.optional().nullable(),
    unitPrice: linePrice.optional().nullable(),
    discountAmount: z.number().min(0, "Discount cannot be negative").max(MONEY_MAX, "Discount is too large").optional().nullable(),
    taxGroupId,
    notes: lineText.notes.optional().nullable(),
  })
  .refine(...discountWithinLine)
  .refine(...repairLineNamed[0])
  .refine(...repairLineNamed[1]);

const upsertRepairOrder = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: pickedId("Vehicle is required"),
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
  });

export const repairOrdersSchemas = {
  "repairOrders.listRepairOrders": z
    .object({ status: z.enum(REPAIR_ORDER_STATUSES.values).optional().nullable() }),
  "repairOrders.getRepairOrder": z.object({ id: idArg }),
  "repairOrders.upsertRepairOrder": upsertRepairOrder,
  "repairOrders.deleteRepairOrder": deleteArgs,
  "repairOrders.updateRepairOrderStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(REPAIR_ORDER_STATUSES.values) }),
  "repairOrders.completeRepairOrder": z.object({ ...mutationBase, id: idArg }),
  "repairOrders.listJobHours": z
    .object({ repairOrderId: optionalIdArg, personnelId: optionalIdArg, from: calendarDate.optional().nullable(), to: calendarDate.optional().nullable() })
    .refine(...inOrder("from", "to", "End date must be on or after the start date")),
  "repairOrders.upsertJobHours": z
    .object({
      ...mutationBase,
      id: optionalIdArg,
      repairOrderId: pickedId("Repair order is required"),
      personnelId: pickedId("A person is required"),
      date: calendarDate,
      hours: z.number().min(JOB_HOURS.min, "Hours must be greater than 0").max(JOB_HOURS.max, "A day has 24 hours at most"),
      notes: notesText.optional().nullable(),
    }),
  "repairOrders.deleteJobHours": deleteArgs,
} satisfies RpcTable<z.ZodTypeAny>;
