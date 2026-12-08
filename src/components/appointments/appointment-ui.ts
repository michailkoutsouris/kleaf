import type { ServiceAppointmentStatus, ServiceAppointmentType } from "@/lib/appointments-storage";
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

/** What kind of workshop visit an appointment is. */
export const APPOINTMENT_TYPE = defineVocabulary<ServiceAppointmentType>({
  service: { label: "Service" },
  diagnosis: { label: "Diagnosis" },
  mot: { label: "MOT / KTEO" },
  tire_swap: { label: "Tire Swap" },
  bodywork: { label: "Bodywork" },
  other: { label: "Other" },
});
