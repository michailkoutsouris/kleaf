import { businessDate, businessToday } from "@/lib/formats";
import { defineVocabulary } from "@/lib/vocabulary";
import { addDays } from "@/shared/business-dates";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES, STAFF_AVAILABILITY_KINDS } from "@/shared/vocabularies";

/** An appointment's status words: label, badge tone and order. */
export const APPOINTMENT_STATUS = defineVocabulary(APPOINTMENT_STATUSES.entries);

/** What kind of workshop visit an appointment is. */
export const APPOINTMENT_TYPE = defineVocabulary(APPOINTMENT_TYPES.entries);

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
