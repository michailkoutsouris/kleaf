// The scheduled start is required here; the handler keeps its own errors
// (vehicle/customer lookup, RO conversion linking) and status/appointment-type
// semantics.
import { amount, calendarDate, dateTime, deleteArgs, emailArg, idArg, inOrder, mutationBase, notesText, optionalIdArg, phoneArg, z, keyText } from "./common";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES } from "../vocabularies";
import { APPOINTMENT_MINUTES } from "../schedule";
import type { RpcTable } from "../rpc-catalogue";
import { APPOINTMENT_MAX } from "../field-limits";

/** The form applies the same order check, so both refuse the same records with the same words. */
export const endsAfterStart = inOrder("scheduledStart", "scheduledEnd", "End time must be after start time");

const upsertServiceAppointment = z
  .object({
    ...mutationBase,
    id: optionalIdArg,
    locationId: optionalIdArg,
    vehicleId: optionalIdArg,
    customerId: optionalIdArg,
    personnelId: optionalIdArg,
    serviceId: optionalIdArg,
    customerName: z.string().trim().max(APPOINTMENT_MAX.customerName).optional().nullable(),
    customerPhone: phoneArg,
    customerEmail: emailArg,
    durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
    totalPrice: amount.optional().nullable(),
    source: keyText.optional().nullable(),
    scheduledStart: dateTime,
    scheduledEnd: dateTime.optional().nullable(),
    bayLabel: z.string().trim().max(APPOINTMENT_MAX.bayLabel).optional().nullable(),
    status: z.enum(APPOINTMENT_STATUSES.values).optional().nullable(),
    appointmentType: z.enum(APPOINTMENT_TYPES.values).optional().nullable(),
    notes: notesText.optional().nullable(),
  })
  .refine(...endsAfterStart);

export const serviceAppointmentsSchemas = {
  "serviceAppointments.listServiceAppointments": z
    .object({ status: z.enum(APPOINTMENT_STATUSES.values).optional().nullable() }),
  "serviceAppointments.getServiceAppointment": z
    .object({ id: optionalIdArg }),
  // A staff member's free slots on the internal schedule, from..to (business dates).
  "serviceAppointments.getAvailableSlots": z
    .object({
      staffId: idArg,
      serviceId: optionalIdArg,
      durationMinutes: z.number().int().min(APPOINTMENT_MINUTES.min).max(APPOINTMENT_MINUTES.max).optional().nullable(),
      from: calendarDate.optional().nullable(),
      to: calendarDate.optional().nullable(),
      excludeAppointmentId: optionalIdArg,
    }),
  "serviceAppointments.upsertServiceAppointment": upsertServiceAppointment,
  "serviceAppointments.deleteServiceAppointment": deleteArgs,
  "serviceAppointments.updateServiceAppointmentStatus": z
    .object({ ...mutationBase, id: idArg, status: z.enum(APPOINTMENT_STATUSES.values) }),
  "serviceAppointments.convertAppointmentToRepairOrder": z
    .object({ ...mutationBase, id: idArg, repairOrderId: optionalIdArg }),
} satisfies RpcTable<z.ZodTypeAny>;
