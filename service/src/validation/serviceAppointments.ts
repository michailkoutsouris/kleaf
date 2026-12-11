// Argument schemas for service/src/routes/serviceAppointments.ts — derived from
// every `args.*` read in the handlers. The scheduled start is required here;
// the handler keeps its own errors (vehicle/customer lookup, RO conversion
// linking) and status/appointment-type semantics.
import {
  calendarDate,
  idArg,
  notesText,
  mutationBase,
  dateString,
  optionalIdArg,
  z,
} from "./common";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES } from "../../../src/shared/vocabularies";
import { APPOINTMENT_MINUTES } from "../../../src/shared/schedule";
import type { RpcTable } from "../routes/types";
import { APPOINTMENT_MAX } from "../../../src/shared/field-limits";

const upsertServiceAppointment = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: optionalIdArg,
    customerId: optionalIdArg,
    personnelId: optionalIdArg,
    serviceId: optionalIdArg,
    customerName: z.string().max(APPOINTMENT_MAX.customerName).optional().nullable(),
    customerPhone: z.string().max(APPOINTMENT_MAX.customerPhone).optional().nullable(),
    customerEmail: z.string().max(APPOINTMENT_MAX.customerEmail).optional().nullable(),
    durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
    totalPrice: z.number().finite().min(0).max(1_000_000_000).optional().nullable(),
    source: z.string().max(50).optional().nullable(),
    scheduledStart: dateString.trim().min(1, "Scheduled start is required"),
    scheduledEnd: dateString.optional().nullable(),
    bayLabel: z.string().max(APPOINTMENT_MAX.bayLabel).optional().nullable(),
    status: z.enum(APPOINTMENT_STATUSES.values).optional().nullable(),
    appointmentType: z.enum(APPOINTMENT_TYPES.values).optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .passthrough();

export const serviceAppointmentsSchemas = {
  "serviceAppointments.listServiceAppointments": z
    .object({ status: z.enum(APPOINTMENT_STATUSES.values).optional().nullable() })
    .passthrough(),
  "serviceAppointments.getServiceAppointment": z
    .object({ id: optionalIdArg })
    .passthrough(),
  // A staff member's free slots on the internal schedule, from..to (business dates).
  "serviceAppointments.getAvailableSlots": z
    .object({
      staffId: idArg,
      serviceId: optionalIdArg,
      durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
      from: calendarDate.optional().nullable(),
      to: calendarDate.optional().nullable(),
      excludeAppointmentId: optionalIdArg,
    })
    .passthrough(),
  "serviceAppointments.upsertServiceAppointment": upsertServiceAppointment,
  "serviceAppointments.deleteServiceAppointment": z
    .object({ ...mutationBase, id: idArg })
    .passthrough(),
  "serviceAppointments.updateServiceAppointmentStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(APPOINTMENT_STATUSES.values) })
    .passthrough(),
  "serviceAppointments.convertAppointmentToRepairOrder": z
    .object({ ...mutationBase, id: idArg, repairOrderId: optionalIdArg })
    .passthrough(),
} satisfies RpcTable<z.ZodTypeAny>;
