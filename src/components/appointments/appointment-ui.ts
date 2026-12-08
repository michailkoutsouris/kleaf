import type { ServiceAppointmentStatus } from "@/lib/appointments-storage";
import { defineVocabulary } from "@/lib/vocabulary";

/** An appointment's status words: label, badge tone and order. */
export const APPOINTMENT_STATUS = defineVocabulary<ServiceAppointmentStatus>({
  scheduled: { label: "Scheduled", tone: "neutral" },
  confirmed: { label: "Confirmed", tone: "neutral" },
  in_progress: { label: "In Progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  no_show: { label: "No Show", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "danger" },
});
