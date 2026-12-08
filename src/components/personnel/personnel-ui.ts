import { CheckCircleIcon, PauseCircleIcon, ProhibitIcon } from "@/components/ui/phosphor-icons";
import type { PersonnelEmploymentType, PersonnelPayType, PersonnelStatus } from "@/lib/storage";
import { defineVocabulary } from "@/lib/vocabulary";

// These labels are the enum codes' own translation keys ("full_time" → "Full-time").

export const PERSONNEL_EMPLOYMENT_TYPE = defineVocabulary<PersonnelEmploymentType>({
  full_time: { label: "full_time" },
  part_time: { label: "part_time" },
  seasonal: { label: "seasonal" },
  contractor: { label: "contractor" },
  temporary: { label: "temporary" },
  intern: { label: "intern" },
});

// The common status is neutral; colour is for the one that needs a look.
export const PERSONNEL_STATUS = defineVocabulary<PersonnelStatus>({
  active: { label: "active", tone: "neutral", icon: CheckCircleIcon },
  on_leave: { label: "on_leave", tone: "warning", icon: PauseCircleIcon },
  offboarded: { label: "offboarded", tone: "neutral", icon: ProhibitIcon },
});

export const PERSONNEL_PAY_TYPE = defineVocabulary<PersonnelPayType>({
  salary: { label: "salary" },
  hourly: { label: "hourly" },
  contract: { label: "contract" },
});
