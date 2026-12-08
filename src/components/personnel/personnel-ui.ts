import { CheckCircleIcon, PauseCircleIcon, ProhibitIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "@/shared/vocabularies";

// These labels are the enum codes' own translation keys ("full_time" → "Full-time").

export const PERSONNEL_EMPLOYMENT_TYPE = defineVocabulary(PERSONNEL_EMPLOYMENT_TYPES.entries);

// The common status is neutral; colour is for the one that needs a look.
export const PERSONNEL_STATUS = defineVocabulary(PERSONNEL_STATUSES.entries, { active: CheckCircleIcon, on_leave: PauseCircleIcon, offboarded: ProhibitIcon });

export const PERSONNEL_PAY_TYPE = defineVocabulary(PERSONNEL_PAY_TYPES.entries);
