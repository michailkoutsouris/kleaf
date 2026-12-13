import { useEffect, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { SettingsPanel, SettingsRow, SettingsSaveButton, SettingsSection } from "@/components/ui/settings-panel";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { savePaymentSettings } from "./settings-storage";
import { useSave } from "@/hooks/use-save";
import { PAYMENT_ACCOUNT_MAX } from "@/shared/field-limits";
import { IBAN_MAX, isValidIban } from "@/shared/iban";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "payment-settings-form";

/**
 * Settings → Bank account. Payable documents print the IBAN and beneficiary,
 * as text, with their RF payment reference. Clearing the IBAN removes them.
 */
export function PaymentSettingsCard() {
  const { countryAlpha2 } = useBusiness();
  const { data: settings } = useSettings();
  const [iban, setIban] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [bic, setBic] = useState("");
  const { saving, save, conflictDialog } = useSave();

  useEffect(() => {
    const payment = settings?.payment;
    if (!payment) return;
    setIban(payment.iban ?? "");
    setBeneficiary(payment.beneficiary ?? "");
    setBic(payment.bic ?? "");
  }, [settings]);

  const configured = Boolean(settings?.payment?.iban);
  const savedPayment = settings?.payment;
  const dirty =
    iban.trim() !== (savedPayment?.iban ?? "") ||
    beneficiary.trim() !== (savedPayment?.beneficiary ?? "") ||
    bic.trim() !== (savedPayment?.bic ?? "");

  // The service refuses an IBAN whose checksum fails; say so here, in the person's language.
  const ibanInvalid = Boolean(iban.trim()) && !isValidIban(iban);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await save(
      (atVersion) => savePaymentSettings({ iban: iban.trim(), beneficiary: beneficiary.trim(), bic: bic.trim() || undefined }, atVersion),
      {
        title: t("Payment settings saved"),
        description: iban.trim()
          ? t("Payable documents now print your bank account and their payment reference.")
          : t("Documents no longer print your bank account."),
      },
    );
  };

  return (
    <SettingsSection
      title={t("Bank account")}
      badge={<Badge tone="neutral">{configured ? t("Active") : t("Not configured")}</Badge>}
      description={t(
        "Invoices and receipts print this account and the document's RF payment reference, for customers who pay by bank transfer.",
      )}
      actions={
        // Outside the <form>; `form` still submits it.
        <SettingsSaveButton
          section={t("Bank account")}
          form={FORM_ID}
          dirty={dirty}
          invalid={ibanInvalid || (Boolean(iban.trim()) && !beneficiary.trim())}
          saving={saving}
        />
      }
    >
      <form id={FORM_ID} onSubmit={submit}>
        <SettingsPanel>
          <SettingsRow
            wideControl
            title="IBAN"
            description={t("The account customers pay into.")}
          >
            <Input
              id="pay-iban"
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="IBAN"
              maxLength={IBAN_MAX}
              autoComplete="off"
              aria-label="IBAN"
              aria-invalid={ibanInvalid || undefined}
              aria-describedby={ibanInvalid ? "pay-iban-error" : undefined}
            />
            {ibanInvalid ? <FieldError id="pay-iban-error">{t("Invalid IBAN")}</FieldError> : null}
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("Beneficiary name")}
            description={t("As registered with your bank")}
          >
            <Input
              id="pay-beneficiary"
              value={beneficiary}
              onChange={(e) => setBeneficiary(e.target.value)}
              placeholder={t("As registered with your bank")}
              maxLength={PAYMENT_ACCOUNT_MAX.beneficiary}
              aria-label={t("Beneficiary name")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={
              <span className="flex items-center gap-1.5">
                BIC
                <span className="font-normal text-muted-foreground">
                  ({t("Optional")})
                </span>
              </span>
            }
            description={t(
              "Your bank's SWIFT code, for transfers from abroad.",
            )}
          >
            <Input
              id="pay-bic"
              value={bic}
              onChange={(e) => setBic(e.target.value)}
              // A BIC is bank (4), country (2) and location (2).
              placeholder={`XXXX${countryAlpha2 ?? "XX"}XX`}
              maxLength={PAYMENT_ACCOUNT_MAX.bic}
              autoComplete="off"
              aria-label="BIC"
            />
          </SettingsRow>
        </SettingsPanel>
      </form>
      {conflictDialog}
    </SettingsSection>
  );
}
