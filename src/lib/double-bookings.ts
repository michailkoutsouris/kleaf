import { t } from "@/lib/i18n";

/** The records a form's dates run into (shared/double-bookings.ts) for the sentence that warns of them: the first few, each in `words`, and how many more. */
export const clashList = <T>(records: readonly T[], words: (record: T) => string): string =>
  [...records.slice(0, 3).map(words), ...(records.length > 3 ? [t("{{count}} more", { count: records.length - 3 })] : [])].join("; ");
