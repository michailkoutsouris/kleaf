import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";

// Canonical appointment boundary for appointment-only pages. The underlying
// CRUD implementation remains shared with the established service appointment
// model so scheduling and vehicle workflows keep one source of truth.
export {
  appointmentSaveFields,
  deleteServiceAppointment,
  saveServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
  type ServiceAppointmentType,
} from "@/lib/vehicles-storage";
