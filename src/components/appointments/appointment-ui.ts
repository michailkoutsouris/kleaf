import type { ServiceAppointmentStatus } from "@/lib/appointments-storage";

export const APPOINTMENT_STATUS_LABELS: Record<
  ServiceAppointmentStatus,
  string
> = {
  scheduled: "Scheduled",
  confirmed: "Confirmed",
  in_progress: "In Progress",
  completed: "Completed",
  no_show: "No Show",
  cancelled: "Cancelled",
};
