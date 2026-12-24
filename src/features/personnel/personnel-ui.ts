import { CheckCircleIcon, PauseCircleIcon, ProhibitIcon } from "@/components/ui/phosphor-icons";
import type { Language } from "@/lib/i18n";
import type { Personnel } from "./personnel-storage";
import { defineVocabulary } from "@/lib/vocabulary";
import { DEFAULT_STAFF_COLOR } from "@/shared/calendar";
import { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "@/shared/vocabularies";

// These labels are the enum codes' own translation keys ("full_time" → "Full-time").

export const PERSONNEL_EMPLOYMENT_TYPE = defineVocabulary(PERSONNEL_EMPLOYMENT_TYPES.entries);

// The common status is neutral; colour is for the one that needs a look.
export const PERSONNEL_STATUS = defineVocabulary(PERSONNEL_STATUSES.entries, { active: CheckCircleIcon, on_leave: PauseCircleIcon, offboarded: ProhibitIcon });

export const PERSONNEL_PAY_TYPE = defineVocabulary(PERSONNEL_PAY_TYPES.entries);

/** An ESCO title's name in the window language: the Greek label in Greek, the English one otherwise (the dataset has only those two). */
export function officialTitleLabel(labels: { en?: string | null; el?: string | null }, language: Language): string {
  return (language === "el" ? labels.el || labels.en : labels.en) || "";
}

/** An ESCO title's codes as every table and picker writes them. */
export function officialTitleCodes(codes: { code?: string | null; iscoCode?: string | null }): string {
  return [codes.code && `ESCO ${codes.code}`, codes.iscoCode && `ISCO-08 ${codes.iscoCode}`].filter(Boolean).join(" · ");
}

type StaffFields = Pick<
  Personnel,
  "fullName" | "preferredName" | "calendarColor" | "department" | "officialTitleLabelEn" | "officialTitleLabelEl" | "officialTitleCode" | "iscoCode"
>;

/** THE way a staff member reads in a row, a picker, a dot or a column head. */
export function staffDisplay(person: StaffFields, language: Language) {
  const title = officialTitleLabel({ en: person.officialTitleLabelEn, el: person.officialTitleLabelEl }, language);
  return {
    name: person.preferredName || person.fullName,
    color: person.calendarColor || DEFAULT_STAFF_COLOR,
    title,
    codes: officialTitleCodes({ code: person.officialTitleCode, iscoCode: person.iscoCode }),
    /** The line under the name: their department, else their title. */
    subtitle: person.department || title,
  };
}

/** Every staff member's name (staffDisplay) by their id, for rows that only name them. */
export const staffNames = (staff: readonly Personnel[], language: Language) => new Map(staff.map((person) => [person.id, staffDisplay(person, language).name]));
