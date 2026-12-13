import { LabelValue } from "@/components/ui/label-value";
import { SelectItem } from "@/components/ui/select";
import { localeName } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** The reference date and figure shown by both format pickers in Settings. */
export const FORMAT_SAMPLE_DATE = "2026-11-25";
export const FORMAT_SAMPLE_NUMBER = 1234.56;

/** Shared SelectItem list for format locale pickers, named and sorted in the interface language. */
export function FormatLocaleOptions({ locales }: { locales: readonly string[] }) {
  const sorted = [...locales]
    .map((locale) => ({ locale, name: localeName(locale) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      {sorted.map(({ locale, name }) => (
        <SelectItem key={locale} value={locale}>
          {name}
        </SelectItem>
      ))}
    </>
  );
}

/** Live "Example: 25/11/2026 · 1.234,56" preview line shared by both format cards. */
export function FormatExample({ date, number }: { date: string; number: string }) {
  return (
    <LabelValue label={t("Example")}>
      <span className="tabular-nums">{`${date} · ${number}`}</span>
    </LabelValue>
  );
}
