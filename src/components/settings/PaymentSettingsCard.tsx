import { useEffect, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Loader2, Save } from "@/components/ui/phosphor-icons";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import type { PaymentSettings } from "@/lib/payment-qr";
import { savePaymentSettings } from "@/lib/storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "payment-settings-form";

/**
 * Organization Settings → Payments (IRIS/SEPA) card (owner/admin). The IBAN +
 * beneficiary drive the payment QR and RF reference printed on payable
 * documents. Clearing the IBAN removes the QR from documents.
 */
export function PaymentSettingsCard() {
  const { toast } = useToast();
  const { data: settings } = useRpcQuery<{
    payment?: PaymentSettings | null;
  }>(api.settings.getSettings, {});
  const [iban, setIban] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [bic, setBic] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const payment = settings?.payment;
    if (!payment) return;
    setIban(payment.iban ?? "");
    setBeneficiary(payment.beneficiary ?? "");
    setBic(payment.bic ?? "");
  }, [settings]);

  const configured = Boolean(settings?.payment?.iban);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await savePaymentSettings({
        iban: iban.trim(),
        beneficiary: beneficiary.trim(),
        bic: bic.trim() || undefined,
      });
      toast({
        title: t("Payment settings saved"),
        description: iban.trim()
          ? t("Payable documents now print an IRIS/SEPA payment QR.")
          : t("The payment QR has been removed from documents."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save payment settings"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title={
        <span className="flex items-center gap-2">
          {t("Payments (IRIS/SEPA)")}
          {configured ? (
            <Badge variant="secondary" size="sm">
              {t("Active")}
            </Badge>
          ) : (
            <Badge variant="outline" size="sm">
              {t("Not configured")}
            </Badge>
          )}
        </span>
      }
      description={t(
        "Business account details for the payment QR printed on invoices and receipts. Customers scan it with their banking app to pay by IRIS/SEPA transfer with the document's RF reference.",
      )}
      actions={
        // Outside the <form>; `form` still submits it.
        <Button
          type="submit"
          form={FORM_ID}
          size="settings-action"
          disabled={saving || (Boolean(iban.trim()) && !beneficiary.trim())}
        >
          <SettingsButtonContent
            icon={
              saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )
            }
            label={saving ? t("Saving…") : t("Save account")}
          />
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={submit}>
        <SettingsPanel>
          <SettingsRow
            wideControl
            title="IBAN"
            description={t("The account the payment QR points at.")}
          >
            <Input
              id="pay-iban"
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="GR00 0000 0000 0000 0000 0000 000"
              maxLength={40}
              autoComplete="off"
              aria-label="IBAN"
            />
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
              maxLength={70}
              aria-label={t("Beneficiary name")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={
              <span className="flex items-center gap-1.5">
                BIC
                <span className="font-normal text-muted-foreground">
                  ({t("optional")})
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
              placeholder="XXXXGRXX"
              maxLength={11}
              autoComplete="off"
              aria-label="BIC"
            />
          </SettingsRow>
        </SettingsPanel>
      </form>
    </SettingsSection>
  );
}
