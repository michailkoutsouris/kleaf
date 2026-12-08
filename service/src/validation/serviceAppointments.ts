// Argument schemas for service/src/routes/serviceAppointments.ts — derived from
// every `args.*` read in the handlers. Types/bounds only; the handler keeps
// its own errors (vehicle/customer lookup, scheduled-start required, RO
// conversion linking) and status/appointment-type semantics.
import {
  calendarDate,
  idArg,
  longText,
  mutationBase,
  dateString,
  optionalIdArg,
  shortText,
  z,
} from "./common";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES } from "../../../src/shared/vocabularies";
import { APPOINTMENT_MINUTES } from "../../../src/shared/schedule";
import type { RpcTable } from "../routes/types";

const upsertServiceAppointment = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: optionalIdArg,
    customerId: optionalIdArg,
    personnelId: optionalIdArg,
    serviceId: optionalIdArg,
    customerName: shortText.optional().nullable(),
    customerPhone: z.string().max(64).optional().nullable(),
    customerEmail: z.string().max(320).optional().nullable(),
    durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
    totalPrice: z.number().finite().min(0).max(1_000_000_000).optional().nullable(),
    source: z.string().max(50).optional().nullable(),
    scheduledStart: dateString.min(1),
    scheduledEnd: dateString.optional().nullable(),
    bayLabel: shortText.optional().nullable(),
    assignedTechnicianName: shortText.optional().nullable(),
    status: z.enum(APPOINTMENT_STATUSES.values).optional().nullable(),
    appointmentType: z.enum(APPOINTMENT_TYPES.values).optional().nullable(),
    notes: longText.optional().nullable(),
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
