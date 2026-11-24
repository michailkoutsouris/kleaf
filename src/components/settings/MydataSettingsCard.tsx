import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Loader2, Save } from "@/components/ui/phosphor-icons";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  saveMydataCredentials,
  type MydataSettings,
} from "@/lib/invoices-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "mydata-settings-form";

/**
 * Organization Settings → myDATA (ΑΑΔΕ) credentials card (owner/admin).
 * Saves the org's ERP-channel aade-user-id + subscription key; the key is
 * write-only — reads come back masked ("••••1a2b").
 */
export function MydataSettingsCard() {
  const { toast } = useToast();
  const { data: settings } = useRpcQuery<MydataSettings>(
    api.mydata.getSettings,
    {},
  );
  const [aadeUserId, setAadeUserId] = useState("");
  const [subscriptionKey, setSubscriptionKey] = useState("");
  const [environment, setEnvironment] = useState<"sandbox" | "production">(
    "sandbox",
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setAadeUserId(settings.aadeUserId ?? "");
    setEnvironment(settings.environment ?? "sandbox");
  }, [settings]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!aadeUserId.trim() || !subscriptionKey.trim()) return;
    setSaving(true);
    try {
      await saveMydataCredentials({
        aadeUserId: aadeUserId.trim(),
        subscriptionKey: subscriptionKey.trim(),
        environment,
      });
      setSubscriptionKey("");
      toast({
        title: t("myDATA credentials saved"),
        description:
          environment === "production"
            ? t("Documents will transmit to the LIVE ΑΑΔΕ environment.")
            : t("Documents will transmit to the ΑΑΔΕ sandbox."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save myDATA credentials"),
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
          myDATA (ΑΑΔΕ)
          {settings?.configured ? (
            <Badge variant="secondary" size="sm">
              {settings.environment === "production"
                ? t("Production")
                : t("Sandbox")}
            </Badge>
          ) : (
            <Badge variant="outline" size="sm">
              {t("Not configured")}
            </Badge>
          )}
        </span>
      }
      description={t(
        "ERP-channel credentials from your ΑΑΔΕ myDATA account. Required before documents can be transmitted.",
      )}
      actions={
        // Outside the <form>; `form` still submits it.
        <Button
          type="submit"
          form={FORM_ID}
          size="settings-action"
          disabled={saving || !aadeUserId.trim() || !subscriptionKey.trim()}
        >
          <SettingsButtonContent
            icon={
              saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )
            }
            label={saving ? t("Saving…") : t("Save credentials")}
          />
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={submit}>
        <SettingsPanel>
          <SettingsRow
            wideControl
            title="aade-user-id"
            description={t("Your myDATA REST API username")}
          >
            <Input
              id="mydata-user"
              value={aadeUserId}
              onChange={(e) => setAadeUserId(e.target.value)}
              placeholder={t("Your myDATA REST API username")}
              maxLength={200}
              autoComplete="off"
              aria-label="aade-user-id"
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("Subscription key")}
            description="Ocp-Apim-Subscription-Key"
          >
            <Input
              id="mydata-key"
              type="password"
              value={subscriptionKey}
              onChange={(e) => setSubscriptionKey(e.target.value)}
              placeholder={
                settings?.subscriptionKeyMasked ??
                t("Ocp-Apim-Subscription-Key")
              }
              maxLength={500}
              autoComplete="new-password"
              aria-label={t("Subscription key")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("Environment")}
            description={t(
              "Sandbox until ΑΑΔΕ approves the channel for live use.",
            )}
          >
            <Select
              value={environment}
              onValueChange={(v) =>
                setEnvironment(v as "sandbox" | "production")
              }
            >
              <SelectTrigger id="mydata-env" aria-label={t("Environment")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sandbox">
                  {t("Sandbox (mydataapidev.aade.gr)")}
                </SelectItem>
                <SelectItem value="production">
                  {t("Production (mydatapi.aade.gr)")}
                </SelectItem>
              </SelectContent>
            </Select>
          </SettingsRow>
        </SettingsPanel>
      </form>
    </SettingsSection>
  );
}
