import {
  createClientMutationId,
  rpcApi,
  rpcMutation,
} from "@/lib/rpc-client";

// Canonical appointment boundary for appointment-only pages. The underlying
// CRUD implementation remains shared with the established service appointment
// model so scheduling and vehicle workflows keep one source of truth.
export {
  deleteServiceAppointment,
  saveServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/vehicles-storage";

export type AppointmentConfirmationResult = {
  sent: boolean;
  skipped: boolean;
  to: string;
};

export async function sendServiceAppointmentConfirmation(
  id: string,
): Promise<AppointmentConfirmationResult> {
  return rpcMutation<AppointmentConfirmationResult>(
    rpcApi.serviceAppointments.emailServiceAppointmentConfirmation,
    {
      id,
      clientMutationId: createClientMutationId(),
    },
  );
}
