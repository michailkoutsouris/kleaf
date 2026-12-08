import { defineVocabulary } from "@/lib/vocabulary";
import { APPOINTMENT_STATUSES, APPOINTMENT_TYPES } from "@/shared/vocabularies";

/** An appointment's status words: label, badge tone and order. */
export const APPOINTMENT_STATUS = defineVocabulary(APPOINTMENT_STATUSES.entries);

/** What kind of workshop visit an appointment is. */
export const APPOINTMENT_TYPE = defineVocabulary(APPOINTMENT_TYPES.entries);
