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
  setFormatOverride,
  useFormatLocale,
} from "@/lib/formats";
import { t } from "@/lib/i18n";
import { FORMAT_SAMPLE_DATE, FORMAT_SAMPLE_NUMBER, FormatExample, FormatLocaleOptions } from "./FormatLocaleOptions";

const FOLLOW_COMPUTER = "computer";

/**
 * How dates, times, numbers and amounts look on this computer: its own locale,
 * or one chosen here. Independent of the interface language.
 */
export function FormatsSettingsCard() {
  useFormatLocale(); // re-render with the new example
  const override = getFormatOverride();

  return (
    <SettingsSection
      title={t("Formats")}
      description={t("How dates, times, numbers and amounts look. The interface language does not change them.")}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Regional format")}
          description={
            <FormatExample
              date={formatDate(FORMAT_SAMPLE_DATE)}
              number={formatNumber(FORMAT_SAMPLE_NUMBER, { minimumFractionDigits: 2 })}
            />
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
              <FormatLocaleOptions locales={FORMAT_LOCALES} />
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
