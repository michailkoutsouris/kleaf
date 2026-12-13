import { useEffect, useState } from "react";

import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SettingsPanel, SettingsRow, SettingsSaveButton, SettingsSection } from "@/components/ui/settings-panel";
import { businessCountryName } from "@/lib/business-countries";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { saveSettings } from "./settings-storage";

/** Settings → the business country (read only), the business currency and the base register amount. */
export function FinancialSettingsCard() {
  const { data: saved } = useSettings();
  const [baseAmount, setBaseAmount] = useState("0");
  // Null only while the settings load.
  const [currency, setCurrency] = useState<string | null>(null);
  const { saving, save, conflictDialog } = useSave();

  const savedBaseText = saved === undefined ? "" : String(saved.baseRegisterAmount);
  useEffect(() => {
    if (!saved) return;
    setBaseAmount(String(saved.baseRegisterAmount));
    setCurrency(saved.currency);
  }, [saved]);

  const parsedBase = baseAmount.trim() === "" ? 0 : Number(baseAmount);
  const baseValid = Number.isFinite(parsedBase) && parsedBase >= 0;
  const dirty =
    saved !== undefined &&
    baseValid &&
    (parsedBase !== saved.baseRegisterAmount || currency !== saved.currency);

  const onSave = () => {
    if (!saved || !currency || !baseValid) return; // the settings are still loading or input is incomplete
    void save((atVersion) => saveSettings({ baseRegisterAmount: parsedBase, currency, version: atVersion ?? saved.version }), {
      title: t("Financial settings updated"),
      description: formatMoney(parsedBase, currency),
      onReload: () => {
        setBaseAmount(savedBaseText);
        setCurrency(saved.currency);
      },
    });
  };

  return (
    <SettingsSection
      title={t("Financial settings")}
      description={t("Set the base register amount and the business currency")}
      actions={<SettingsSaveButton section={t("Financial settings")} dirty={dirty} saving={saving} onSave={onSave} />}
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
            id="businessCurrency"
            aria-label={t("Business currency")}
            value={currency ?? ""}
            onChange={setCurrency}
            disabled={saving}
          />
        </SettingsRow>

        <SettingsRow
          wideControl
          title={t("Base register amount")}
          description={t("This amount will be subtracted from the register balance in calculations")}
        >
          <MoneyInput
            id="baseAmount"
            currencyCode={currency}
            value={baseAmount}
            onChange={(event) => setBaseAmount(event.target.value)}
            disabled={saving}
            step="10"
            aria-label={t("Base register amount")}
          />
        </SettingsRow>
      </SettingsPanel>
      {conflictDialog}
    </SettingsSection>
  );
}
