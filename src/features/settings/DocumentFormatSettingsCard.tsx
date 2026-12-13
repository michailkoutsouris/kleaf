import { Select, SelectContent, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useBusiness } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { t } from "@/lib/i18n";
import { DOCUMENT_FORMATS } from "@/shared/country-presets";
import { formatDocumentDate, formatDocumentNumber } from "@/shared/document-format";
import { FORMAT_SAMPLE_DATE, FORMAT_SAMPLE_NUMBER, FormatExample, FormatLocaleOptions } from "./FormatLocaleOptions";
import { saveDocumentFormat } from "./settings-storage";

/**
 * The date and number format every document prints in, whatever its
 * language. Until one is chosen it follows the business country.
 */
export function DocumentFormatSettingsCard() {
  const { documentLocale: current } = useBusiness();
  const { saving, save, conflictDialog } = useSave();

  return (
    <SettingsSection
      title={t("Date and number format")}
      description={t("Quotes, invoices, receipts and letters print their dates and amounts in this format, whatever their language.")}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Format")}
          description={
            <FormatExample
              date={formatDocumentDate(FORMAT_SAMPLE_DATE, current)}
              number={formatDocumentNumber(FORMAT_SAMPLE_NUMBER, current)}
            />
          }
        >
          <Select value={current} onValueChange={(locale) => save((atVersion) => saveDocumentFormat(locale, atVersion))} disabled={saving}>
            <SelectTrigger aria-label={t("Date and number format")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <FormatLocaleOptions locales={DOCUMENT_FORMATS} />
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
      {conflictDialog}
    </SettingsSection>
  );
}
