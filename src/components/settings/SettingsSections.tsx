import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { businessCountryName } from "@/lib/business-countries";
import { t } from "@/lib/i18n";

interface SettingsCashRegisterSectionProps {
  /** The business country chosen at setup; null in a business file from before setup asked. */
  country?: string | null;
  baseAmount: number;
  /** The business currency; null until one is chosen. */
  currency: string | null;
  savingBaseAmount: boolean;
  /** True once the amount or the currency differs from the saved settings. */
  dirty: boolean;
  onBaseAmountChange: (value: number) => void;
  onCurrencyChange: (value: string) => void;
  onSave: () => void;
}

const SettingsCashRegisterSection = ({
  country,
  baseAmount,
  currency,
  savingBaseAmount,
  dirty,
  onBaseAmountChange,
  onCurrencyChange,
  onSave,
}: SettingsCashRegisterSectionProps) => {
  return (
    <SettingsSection
      title={t("Financial Settings")}
      description={t(
        "Set the base register amount and the business currency",
      )}
      actions={
        <Button onClick={onSave} disabled={!dirty} loading={savingBaseAmount}>
          <FloppyDiskIcon className="h-4 w-4" />
          {t("Save Settings")}
        </Button>
      }
    >
      <SettingsPanel>
        {/* Both rows are wideControl so the select and the money input stretch
            to the SAME column width — without it each cell hugs its own
            content and the two controls end up different sizes. */}
        {country ? (
          <SettingsRow
            wideControl
            title={t("Business country")}
            description={t("Chosen when this business file was created. Its country preset filled in the business currency, taxes and document rules.")}
          >
            <Input readOnly value={businessCountryName(country)} aria-label={t("Business country")} />
          </SettingsRow>
        ) : null}

        <SettingsRow
          wideControl
          title={t("Business currency")}
          description={t(
            "The one currency for every price, total and document in this business file",
          )}
        >
          <CurrencySelect
            id="organizationCurrency"
            aria-label={t("Business currency")}
            value={currency ?? undefined}
            onValueChange={onCurrencyChange}
            disabled={savingBaseAmount}
          />
        </SettingsRow>

        <SettingsRow
          wideControl
          title={t("Base Register Amount")}
          description={t(
            "This amount will be subtracted from the register balance in calculations",
          )}
        >
          <MoneyInput
            id="baseAmount"
            currencyCode={currency}
            value={baseAmount}
            onChange={(event) => onBaseAmountChange(Number(event.target.value))}
            disabled={savingBaseAmount}
            min="0"
            step="10"
            aria-label={t("Base Register Amount")}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
};

export { SettingsCashRegisterSection };
