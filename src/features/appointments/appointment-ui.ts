import { businessDate, businessToday } from "@/lib/formats";
import { CarIcon, CircleIcon, DotsThreeIcon, MagnifyingGlassIcon, ShieldCheckIcon, WrenchIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { addDays } from "@/shared/business-dates";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES, STAFF_AVAILABILITY_KINDS } from "@/shared/vocabularies";
import { ANCHOR_MODES, BACK_TO_BACK_MODES, DURATION_MODES } from "@/shared/schedule";

/** An appointment's status words: label, badge tone and order. */
export const APPOINTMENT_STATUS = defineVocabulary(APPOINTMENT_STATUSES.entries);

/** What kind of workshop visit an appointment is. */
export const APPOINTMENT_TYPE = defineVocabulary(APPOINTMENT_TYPES.entries, { service: WrenchIcon, diagnosis: MagnifyingGlassIcon, inspection: ShieldCheckIcon, tire_swap: CircleIcon, bodywork: CarIcon, other: DotsThreeIcon });

/**
 * A workshop visit is about a vehicle: it has one, or a workshop type other
 * than the schedule's plain service. Its form, actions and links follow this,
 * wherever the appointment is opened.
 */
export const isWorkshopVisit = (appointment: { vehicleId?: string | null; appointmentType?: string | null }): boolean =>
  Boolean(appointment.vehicleId) || (appointment.appointmentType ?? "service") !== "service";

/** The schedule rules' choices (Settings > Schedule). */
export const BACK_TO_BACK_MODE = defineVocabulary(BACK_TO_BACK_MODES.entries);
export const DURATION_MODE = defineVocabulary(DURATION_MODES.entries);
export const ANCHOR_MODE = defineVocabulary(ANCHOR_MODES.entries);

/** Whether a staff availability entry is time off or a day's special hours. */
export const STAFF_AVAILABILITY_KIND = defineVocabulary(STAFF_AVAILABILITY_KINDS.entries);

/**
 * The appointments table's date-range filter: no range, or the appointment
 * starts today, in the next 7 days or in the next 30, counted in business
 * days like the rest of the page, not the computer's.
 */
export const startsInDateRange = (range: string | undefined, scheduledStart: string, timeZone: string): boolean => {
  if (!range) return true;
  const start = businessToday(timeZone);
  const end = addDays(start, range === "today" ? 1 : range === "week" ? 7 : range === "month" ? 30 : 0);
  const day = businessDate(scheduledStart, timeZone);
  return day >= start && day < end;
};
