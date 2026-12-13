import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useBusiness } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { t } from "@/lib/i18n";
import { DOCUMENT_FORMATS } from "@/shared/country-presets";
import { formatDocumentDate, formatDocumentNumber } from "@/shared/document-format";
import { saveDocumentFormat } from "./settings-storage";

// A format is shown by what it prints, which tells two locales apart better than their names.
const sample = (locale: string) => `${formatDocumentDate("2026-12-31", locale)} · ${formatDocumentNumber(1234.56, locale)}`;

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
        <SettingsRow title={t("Format")}>
          <Select value={current} onValueChange={(locale) => save((atVersion) => saveDocumentFormat(locale, atVersion))} disabled={saving}>
            <SelectTrigger aria-label={t("Date and number format")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOCUMENT_FORMATS.map((locale) => (
                <SelectItem key={locale} value={locale}>
                  {sample(locale)} ({locale})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
      {conflictDialog}
    </SettingsSection>
  );
}
