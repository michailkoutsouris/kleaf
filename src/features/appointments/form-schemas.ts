// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import * as z from "zod";

import { argsOf, requiredDate, withEmailShape } from "@/lib/validation";
import { inOrder } from "@/shared/rpc-schemas/common";

const appointmentArgs = argsOf("serviceAppointments.upsertServiceAppointment");
export const serviceAppointmentSchema = appointmentArgs
  .pick({ customerName: true, customerPhone: true, durationMinutes: true, totalPrice: true, scheduledEnd: true, bayLabel: true, notes: true })
  .extend({
    // Each left out sends null, so the server clears it.
    vehicleId: appointmentArgs.shape.vehicleId.nullable(),
    customerId: appointmentArgs.shape.customerId.nullable(),
    personnelId: appointmentArgs.shape.personnelId.nullable(),
    serviceId: appointmentArgs.shape.serviceId.nullable(),
    customerEmail: withEmailShape(appointmentArgs.shape.customerEmail),
    scheduledStart: requiredDate(appointmentArgs.shape.scheduledStart, "Pick a start time for the appointment."),
    status: appointmentArgs.shape.status.unwrap(),
    appointmentType: appointmentArgs.shape.appointmentType.unwrap(),
  })
  .refine(...inOrder("scheduledStart", "scheduledEnd", "End time must be after start time"));

/**
 * A staff availability entry (ClosureDialog). The start and the end are each a
 * date and a time; `allDay` leaves the times out. Their refusals show under the
 * `start` and `end` pickers.
 */
export const closureSchema = z
  .object({
    // The staff it is for, or the "everyone" choice.
    personnelIds: z.array(z.string()).min(1, "Choose a staff member before saving the closure."),
    startDate: z.string(),
    endDate: z.string(),
    startTime: z.string(),
    endTime: z.string(),
    allDay: z.boolean(),
    notes: argsOf("staffAvailability.upsertStaffAvailability").shape.notes,
  })
  .superRefine((data, ctx) => {
    const pickTimes = "Pick a start and end time for the closure.";
    if (!data.startDate || (!data.allDay && !data.startTime)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["start"], message: pickTimes });
    }
    const endsBeforeStart =
      data.endDate < data.startDate ||
      (!data.allDay && data.endDate === data.startDate && data.endTime <= data.startTime);
    if (!data.allDay && !data.endTime) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end"], message: pickTimes });
    } else if (endsBeforeStart) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end"], message: "End time must be after start time" });
    }
  });
