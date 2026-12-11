import { useEffect, useState } from "react";

import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { businessCountryName } from "@/lib/business-countries";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { saveSettings } from "@/lib/settings-storage";

/** Settings → the business country (read only), the business currency and the base register amount. */
export function FinancialSettingsCard() {
  const { data: saved } = useSettings();
  const [baseAmount, setBaseAmount] = useState(0);
  // Null only while the settings load.
  const [currency, setCurrency] = useState<string | null>(null);
  const { saving, save } = useSave();

  useEffect(() => {
    if (!saved) return;
    setBaseAmount(saved.baseRegisterAmount);
    setCurrency(saved.currency);
  }, [saved]);

  const dirty = saved !== undefined && (baseAmount !== saved.baseRegisterAmount || currency !== saved.currency);

  const onSave = () => {
    if (!saved || !currency) return; // the settings are still loading
    void save(() => saveSettings({ baseRegisterAmount: baseAmount, currency, version: saved.version }), {
      title: t("Financial settings updated"),
      description: formatMoney(baseAmount, currency),
    });
  };

  return (
    <SettingsSection
      title={t("Financial Settings")}
      description={t("Set the base register amount and the business currency")}
      actions={
        <Button onClick={onSave} disabled={!dirty} loading={saving}>
          <FloppyDiskIcon />
          {t("Save Settings")}
        </Button>
      }
    >
      <SettingsPanel>
        {/* Both rows are wideControl so the select and the money input stretch
            to the SAME column width — without it each cell hugs its own
            content and the two controls end up different sizes. */}
        {saved?.country ? (
          <SettingsRow
            wideControl
            title={t("Business country")}
            description={t("Chosen when this business file was created. Its country preset filled in the business currency, taxes and document rules.")}
          >
            <Input readOnly value={businessCountryName(saved.country)} aria-label={t("Business country")} />
          </SettingsRow>
        ) : null}

        <SettingsRow
          wideControl
          title={t("Business currency")}
          description={t("The one currency for every price, total and document in this business file")}
        >
          <CurrencyPicker
            id="organizationCurrency"
            aria-label={t("Business currency")}
            value={currency ?? ""}
            onChange={setCurrency}
            disabled={saving}
          />
        </SettingsRow>

        <SettingsRow
          wideControl
          title={t("Base Register Amount")}
          description={t("This amount will be subtracted from the register balance in calculations")}
        >
          <MoneyInput
            id="baseAmount"
            currencyCode={currency}
            value={baseAmount}
            onChange={(event) => setBaseAmount(Number(event.target.value))}
            disabled={saving}
            min="0"
            step="10"
            aria-label={t("Base Register Amount")}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
