import { useEffect, useState, type FormEvent } from "react";

import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Save } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { saveDocumentSeries } from "@/lib/document-series-storage";
import { t } from "@/lib/i18n";
import { DOCUMENT_KIND_LABELS } from "@/lib/invoice-format";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { DocumentSeries } from "@/shared/business-documents";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "document-series-form";

/**
 * Settings → Document series: each kind of business document's prefix and
 * whether its numbering restarts each year. A change applies from the next
 * document; documents already issued keep their numbers.
 */
export function DocumentSeriesSettingsCard() {
  const { toast } = useToast();
  const { data } = useRpcQuery<{ documentSeries?: DocumentSeries[] }>(api.settings.getSettings, {});
  const saved = data?.documentSeries;
  const [series, setSeries] = useState<DocumentSeries[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => setSeries(saved ?? []), [saved]);

  const change = (kind: DocumentSeries["kind"], patch: Partial<DocumentSeries>) =>
    setSeries((current) => current.map((entry) => (entry.kind === kind ? { ...entry, ...patch } : entry)));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const changed = series
      .map((entry) => ({ ...entry, prefix: entry.prefix.trim() }))
      .filter((entry) => {
        const before = saved?.find((s) => s.kind === entry.kind);
        return entry.prefix !== before?.prefix || entry.yearlyReset !== before?.yearlyReset;
      });
    setSaving(true);
    try {
      for (const entry of changed) await saveDocumentSeries(entry);
      toast({ title: t("Changes saved"), description: t("New documents take the next number in their series.") });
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
      aria-label={t("Document series")}
      title={t("Document series")}
      description={t(
        "Each kind of business document numbers from its own series. A new prefix or yearly restart applies from the next document.",
      )}
      actions={
        <Button type="submit" form={FORM_ID} disabled={saving}>
          <SettingsButtonContent
            showLabelOnMobile
            icon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            label={saving ? t("Saving...") : t("Save series")}
          />
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <SettingsPanel>
          {series.map((entry) => {
            const kind = t(DOCUMENT_KIND_LABELS[entry.kind]);
            return (
              <SettingsRow key={entry.kind} wideControl title={kind}>
                <div className="flex items-center gap-4">
                  <Input
                    value={entry.prefix}
                    maxLength={16}
                    onChange={(e) => change(entry.kind, { prefix: e.target.value })}
                    aria-label={t("{{kind}} prefix").replace("{{kind}}", kind)}
                  />
                  <div className="flex shrink-0 items-center gap-2 text-sm">
                    <Switch
                      checked={entry.yearlyReset}
                      onCheckedChange={(yearlyReset) => change(entry.kind, { yearlyReset })}
                      aria-label={t("{{kind}}: restart numbering each year").replace("{{kind}}", kind)}
                    />
                    <span aria-hidden="true">{t("Restart numbering each year")}</span>
                  </div>
                </div>
              </SettingsRow>
            );
          })}
        </SettingsPanel>
      </form>
    </SettingsSection>
  );
}
