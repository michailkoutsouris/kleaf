import { useState } from "react";

import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { switchDocumentNotice } from "@/lib/document-series-storage";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { noticeText, type DocumentValidity } from "@/shared/business-documents";

/**
 * Settings → the notice business documents carry, from the business file's
 * document-validity setting: shown where documents carry one, with a switch
 * where the owner may turn it off (Other's neutral notice). Nothing where
 * self-issued documents are valid.
 */
export function DocumentNoticeSettingsCard() {
  const { toast } = useToast();
  const language = useLanguage();
  const { data } = useRpcQuery<{ documentValidity?: DocumentValidity | null }>(api.settings.getSettings, {});
  const [saving, setSaving] = useState(false);
  const validity = data?.documentValidity;
  const notice = validity?.notice;
  if (!validity || !notice || validity.requiresCertifiedChannel === false) return null;
  const required = validity.requiresCertifiedChannel === true;

  const onSwitch = async (on: boolean) => {
    setSaving(true);
    try {
      await switchDocumentNotice({ ...validity, notice }, on);
      toast({ title: t("Changes saved") });
    } catch (err) {
      toast({
        title: t("Couldn't save changes"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      aria-label={t("Notice on documents")}
      title={t("Notice on documents")}
      description={t("Documents you issue carry this notice. Documents already issued keep the one they were issued with.")}
    >
      <SettingsPanel>
        <SettingsRow
          title={noticeText({ nonFiscal: required, text: notice.text }, language)}
          description={
            required
              ? t("Your business country requires certified software or an online channel for tax documents, so every document carries it.")
              : t("Your business country has no preset, so the notice makes no claim either way. Turn it off if documents you issue yourself are valid where you work.")
          }
        >
          <Switch
            aria-label={t("Print the notice on documents")}
            checked={required || notice.on}
            disabled={required || saving}
            onCheckedChange={(on) => void onSwitch(on)}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
