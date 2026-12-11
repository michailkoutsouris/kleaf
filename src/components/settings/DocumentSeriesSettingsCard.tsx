import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { saveDocumentSeries } from "@/lib/settings-storage";
import { t } from "@/lib/i18n";
import { DOCUMENT_KIND } from "@/features/invoicing/invoice-format";
import { DOCUMENT_PREFIX_MAX, type DocumentSeries } from "@/shared/business-documents";
import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";

/** Ties the header Save button to the form it lives outside of. */
const FORM_ID = "document-series-form";

/**
 * Settings → Document series: each kind of business document's prefix and
 * whether its numbering restarts each year. A change applies from the next
 * document; documents already issued keep their numbers.
 */
export function DocumentSeriesSettingsCard() {
  const { data } = useSettings();
  const saved = data?.documentSeries;
  const [series, setSeries] = useState<DocumentSeries[]>([]);
  const { saving, save } = useSave();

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
    await save(
      async () => {
        // Each write after the first names the version the one before it saved.
        let version: number | undefined;
        for (const entry of changed) ({ version } = await saveDocumentSeries(entry, version));
      },
      { description: t("New documents take the next number in their series.") },
    );
  };

  return (
    <SettingsSection
      aria-label={t("Document series")}
      title={t("Document series")}
      description={t(
        "Each kind of business document numbers from its own series. A new prefix or yearly restart applies from the next document.",
      )}
      actions={
        <Button type="submit" form={FORM_ID} loading={saving} loadingLabel={t("Saving…")} disabled={saving}>
          <FloppyDiskIcon />
          {t("Save series")}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <SettingsPanel>
          {series.map((entry) => {
            const kind = DOCUMENT_KIND.label(entry.kind);
            return (
              <SettingsRow key={entry.kind} wideControl title={kind}>
                <div className="flex items-center gap-4">
                  <Input
                    value={entry.prefix}
                    maxLength={DOCUMENT_PREFIX_MAX}
                    onChange={(e) => change(entry.kind, { prefix: e.target.value })}
                    aria-label={t("{{kind}} prefix", { kind })}
                  />
                  <div className="flex shrink-0 items-center gap-2 text-sm">
                    <Switch
                      checked={entry.yearlyReset}
                      onCheckedChange={(yearlyReset) => change(entry.kind, { yearlyReset })}
                      aria-label={t("{{kind}}: restart numbering each year", { kind })}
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
