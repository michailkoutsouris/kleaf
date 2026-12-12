import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import {
  FORMAT_LOCALES,
  formatDate,
  formatNumber,
  getFormatOverride,
  localeName,
  setFormatOverride,
  useFormatLocale,
} from "@/lib/formats";
import { t } from "@/lib/i18n";
import { LabelValue } from "@/components/ui/label-value";

const FOLLOW_COMPUTER = "computer";
const SAMPLE_DATE = new Date(2026, 10, 25);

/**
 * How dates, times, numbers and amounts look on this computer: its own locale,
 * or one chosen here. Independent of the interface language.
 */
export function FormatsSettingsCard() {
  useFormatLocale(); // re-render with the new example
  const override = getFormatOverride();
  const locales = [...FORMAT_LOCALES]
    .map((locale) => ({ locale, name: localeName(locale) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const example = `${formatDate(SAMPLE_DATE)} · ${formatNumber(1234.56, { minimumFractionDigits: 2 })}`;

  return (
    <SettingsSection
      title={t("Formats")}
      description={t("How dates, times, numbers and amounts look. The interface language does not change them.")}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Regional format")}
          description={
            <>
              <LabelValue label={t("Example")}>
                <span className="tabular-nums">{example}</span>
              </LabelValue>
            </>
          }
        >
          <Select
            value={override ?? FOLLOW_COMPUTER}
            onValueChange={(value) => setFormatOverride(value === FOLLOW_COMPUTER ? null : value)}
          >
            <SelectTrigger aria-label={t("Regional format")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FOLLOW_COMPUTER}>{t("Follow the computer")}</SelectItem>
              {locales.map(({ locale, name }) => (
                <SelectItem key={locale} value={locale}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
