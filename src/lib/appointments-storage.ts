// Service appointments: the schedule's and the workshop's. Writes are awaited
// RPC mutations; the committed change refreshes every read (query-client.ts).
import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";
import type { EnumValue } from "@/shared/vocabulary";
import type { APPOINTMENT_STATUSES, APPOINTMENT_TYPES } from "@/shared/vocabularies";

export type ServiceAppointmentStatus = EnumValue<typeof APPOINTMENT_STATUSES>;
export type ServiceAppointmentType = EnumValue<typeof APPOINTMENT_TYPES>;

export type ServiceAppointmentRecord = {
  id: string;
  publicId: string;
  vehicleId?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  personnelPublicId?: string;
  servicePublicId?: string;
  durationMinutes?: number;
  totalPrice?: number;
  source?: "internal" | "closure";
  scheduledStart: string;
  scheduledEnd?: string;
  bayLabel?: string;
  assignedTechnicianName?: string;
  status: ServiceAppointmentStatus;
  appointmentType: ServiceAppointmentType;
  notes?: string;
  repairOrderId?: string;
  locationId?: string | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

// ── Service Appointments ────────────────────────────────────────────

export type ServiceAppointmentSavePayload = {
  vehicleId?: string | null;
  customerId?: string | null;
  personnelId?: string | null;
  serviceId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  durationMinutes?: number;
  totalPrice?: number;
  source?: "internal" | "closure";
  scheduledStart: string;
  scheduledEnd?: string;
  bayLabel?: string;
  assignedTechnicianName?: string;
  status: ServiceAppointmentStatus;
  appointmentType: ServiceAppointmentType;
  notes?: string;
  locationId?: string | null;
};

/**
 * Every field a save sends, as the record has them. A save that changes a
 * few fields (a drag on the schedule, a dialog that does not show them all)
 * starts from this, so it never resets the rest (the workshop type, the vehicle).
 */
export function appointmentSaveFields(appointment: ServiceAppointmentRecord): ServiceAppointmentSavePayload {
  return {
    vehicleId: appointment.vehicleId ?? null,
    customerId: appointment.customerId ?? null,
    personnelId: appointment.personnelPublicId ?? null,
    serviceId: appointment.servicePublicId ?? null,
    customerName: appointment.customerName,
    customerPhone: appointment.customerPhone,
    customerEmail: appointment.customerEmail,
    durationMinutes: appointment.durationMinutes,
    totalPrice: appointment.totalPrice,
    source: appointment.source,
    scheduledStart: appointment.scheduledStart,
    scheduledEnd: appointment.scheduledEnd,
    bayLabel: appointment.bayLabel,
    assignedTechnicianName: appointment.assignedTechnicianName,
    status: appointment.status,
    appointmentType: appointment.appointmentType,
    notes: appointment.notes,
    locationId: appointment.locationId ?? null,
  };
}

export async function saveServiceAppointment(
  payload: ServiceAppointmentSavePayload,
  options?: {
    id?: string;
    expectedVersion?: number;
  },
): Promise<ServiceAppointmentRecord> {
  const publicId = options?.id ?? publicIdWith("APT");
  const args = {
    id: publicId,
    vehicleId: payload.vehicleId,
    customerId: payload.customerId ?? undefined,
    personnelId: payload.personnelId ?? undefined,
    serviceId: payload.serviceId ?? undefined,
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    customerEmail: payload.customerEmail,
    durationMinutes: payload.durationMinutes,
    totalPrice: payload.totalPrice,
    source: payload.source,
    scheduledStart: payload.scheduledStart,
    scheduledEnd: payload.scheduledEnd,
    bayLabel: payload.bayLabel,
    assignedTechnicianName: payload.assignedTechnicianName,
    status: payload.status,
    appointmentType: payload.appointmentType,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    expectedVersion: options?.expectedVersion,
  };
  const saved = await rpcMutation<ServiceAppointmentRecord>(api.serviceAppointments.upsertServiceAppointment, args);
  return saved;
}

export async function deleteServiceAppointment(
  id: string,
  options?: { expectedVersion?: number },
) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.serviceAppointments.deleteServiceAppointment,
    {
      id,
      expectedVersion: options?.expectedVersion,
    },
  );
  return saved;
}

export async function updateServiceAppointmentStatus(
  id: string,
  version: number | undefined,
  status: ServiceAppointmentStatus,
) {
  const saved = await rpcMutation<ServiceAppointmentRecord>(
    api.serviceAppointments.updateServiceAppointmentStatus,
    {
      id,
      status,
      expectedVersion: version,
    },
  );
  return saved;
}

export async function convertAppointmentToRepairOrder(
  id: string,
  version: number | undefined,
  options?: { repairOrderPublicId?: string },
) {
  const repairOrderPublicId =
    options?.repairOrderPublicId ?? publicIdWith("ROR");
  const saved = await rpcMutation<{ repairOrderPublicId: string }>(
    api.serviceAppointments.convertAppointmentToRepairOrder,
    {
      id,
      expectedVersion: version,
      repairOrderId: repairOrderPublicId,
    },
  );
  return saved;
}

