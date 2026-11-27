import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Loader2, Pencil, Plus, Save, X } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { createClientPublicId } from "@/lib/storage";
import { savePricesIncludeTax, saveTaxCode, saveTaxGroup } from "@/lib/taxes-storage";
import { pickWording, wordingLanguage, type TaxCode, type TaxGroup, type TaxKind, type Wording } from "@/shared/tax-engine";

export const TAX_KIND_LABELS: Record<TaxKind, string> = {
  standard: "Standard",
  reduced: "Reduced",
  zero: "Zero-rated",
  exempt: "Exempt",
  "reverse-charge": "Reverse charge",
};

export const formatTaxRate = (rate: number) => formatNumber(rate / 100, { style: "percent", maximumFractionDigits: 4 });

/** `wording` with `text` in `language`; the other languages keep theirs. */
const withWording = (wording: Wording | undefined, language: string, text: string): Wording => {
  const { [language]: _, ...others } = wording ?? {};
  return text.trim() ? { ...others, [language]: text.trim() } : others;
};

type Editing<T> = { record: T | null } | null;

/** Wording the business file holds (a preset's, or the owner's), marked with its language. */
function WordingText({ wording, fallback = "" }: { wording: Wording | undefined; fallback?: string }) {
  const { language } = useTaxSettings();
  const text = pickWording(wording, language);
  return text ? <span lang={wordingLanguage(wording, language)}>{text}</span> : <>{fallback}</>;
}

/** The parts that are there, separated by `separator`, each its own text so the interface wording translates apart from the data. */
const joined = (parts: ReactNode[], separator = " · ") =>
  parts.filter(Boolean).map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? separator : null}
      {part}
    </Fragment>
  ));

/**
 * Settings → whether catalog prices include tax, tax codes and tax groups, all
 * seeded from the country preset at setup. Each save adds or replaces one code
 * or group; sales already saved keep the taxes they were saved with.
 */
export function TaxSettingsCard() {
  const { settings, pricesIncludeTax, wording } = useTaxSettings();
  const [code, setCode] = useState<Editing<TaxCode>>(null);
  const [group, setGroup] = useState<Editing<TaxGroup>>(null);
  const codes = settings.taxCodes ?? [];
  const prices = useSaving();

  return (
    <>
      <SettingsSection title={t("Catalog prices")}>
        <SettingsPanel>
          <SettingsRow
            title={t("Catalog prices include tax")}
            description={t(
              "Filled in from the business country. Price lists say this for their own prices. Sales already saved keep their totals.",
            )}
          >
            <Switch
              aria-label={t("Catalog prices include tax")}
              checked={pricesIncludeTax}
              disabled={prices.busy}
              onCheckedChange={(on) => void prices.run(() => savePricesIncludeTax(on))}
            />
          </SettingsRow>
        </SettingsPanel>
      </SettingsSection>

      <SettingsSection
        aria-label={t("Tax codes")}
        title={t("Tax codes")}
        description={t("Each tax with its rate and the note printed on documents. A new rate applies to new sales only.")}
        actions={
          <Button size="settings-action" onClick={() => setCode({ record: null })}>
            <SettingsButtonContent icon={<Plus className="h-4 w-4" />} label={t("Add tax code")} />
          </Button>
        }
      >
        <SettingsPanel>
          {codes.map((entry) => {
            const label = wording(entry.label) || entry.id;
            return (
              <SettingsRow
                key={entry.id}
                title={<WordingText wording={entry.label} fallback={entry.id} />}
                description={joined([
                  formatTaxRate(entry.rate),
                  t(TAX_KIND_LABELS[entry.kind]),
                  entry.applyOnTop && t("On top of earlier taxes"),
                  wording(entry.note) && <WordingText wording={entry.note} />,
                ])}
              >
                <Button variant="ghost" size="icon" aria-label={`${t("Edit")} ${label}`} onClick={() => setCode({ record: entry })}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </SettingsRow>
            );
          })}
        </SettingsPanel>
      </SettingsSection>

      <SettingsSection
        aria-label={t("Tax groups")}
        title={t("Tax groups")}
        description={t("The taxes a line carries together. Catalog items, customers and sale lines pick a group.")}
        actions={
          <Button size="settings-action" onClick={() => setGroup({ record: null })}>
            <SettingsButtonContent icon={<Plus className="h-4 w-4" />} label={t("Add tax group")} />
          </Button>
        }
      >
        <SettingsPanel>
          {(settings.taxGroups ?? []).map((entry) => {
            const label = wording(entry.label) || entry.id;
            return (
              <SettingsRow
                key={entry.id}
                title={<WordingText wording={entry.label} fallback={entry.id} />}
                description={joined([
                  entry.codes.length
                    ? joined(
                        entry.codes.map((id) => <WordingText key={id} wording={codes.find((c) => c.id === id)?.label} fallback={id} />),
                        " + ",
                      )
                    : t("No tax"),
                  entry.id === settings.defaultTaxGroup && t("Business default"),
                ])}
              >
                <Button variant="ghost" size="icon" aria-label={`${t("Edit")} ${label}`} onClick={() => setGroup({ record: entry })}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </SettingsRow>
            );
          })}
        </SettingsPanel>
      </SettingsSection>

      <TaxCodeDialog editing={code} onClose={() => setCode(null)} />
      <TaxGroupDialog
        editing={group}
        codes={codes}
        isDefault={group?.record?.id === settings.defaultTaxGroup}
        onClose={() => setGroup(null)}
      />
    </>
  );
}

/** Saves through `save`, toasting a failure; returns whether it worked. */
function useSaving() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (save: () => Promise<void>) => {
    setBusy(true);
    try {
      await save();
      toast({ title: t("Changes saved") });
      return true;
    } catch (err) {
      toast({
        title: t("Couldn't save changes"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function SwitchField({
  id,
  label,
  ...props
}: { id: string; label: string; checked: boolean; disabled?: boolean; onCheckedChange: (checked: boolean) => void }) {
  return (
    <Field className="flex items-center justify-between space-x-2">
      <FieldLabel htmlFor={id} className="cursor-pointer">
        {label}
      </FieldLabel>
      <Switch id={id} {...props} />
    </Field>
  );
}

function DialogButtons({ busy, isNew, addLabel, onClose }: { busy: boolean; isNew: boolean; addLabel: string; onClose: () => void }) {
  return (
    <FormDialogFooter>
      <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
        <X />
        {t("Cancel")}
      </Button>
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : isNew ? <Plus /> : <Save />}
        {isNew ? addLabel : t("Save changes")}
      </Button>
    </FormDialogFooter>
  );
}

function TaxCodeDialog({ editing, onClose }: { editing: Editing<TaxCode>; onClose: () => void }) {
  const { language, wording } = useTaxSettings();
  const { busy, run } = useSaving();
  const record = editing?.record ?? null;
  const [form, setForm] = useState({ name: "", rate: "", kind: "standard" as TaxKind, note: "", applyOnTop: false });

  useEffect(() => {
    if (!editing) return;
    setForm({
      name: wording(record?.label),
      rate: record ? String(record.rate) : "",
      kind: record?.kind ?? "standard",
      note: wording(record?.note),
      applyOnTop: record?.applyOnTop ?? false,
    });
  }, [editing]); // re-fill only when the dialog opens on a record

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const rate = Number(form.rate);
    if (!form.name.trim() || form.rate.trim() === "" || !Number.isFinite(rate) || rate < 0 || rate > 100) return;
    const saved = await run(() =>
      saveTaxCode({
        id: record?.id ?? createClientPublicId("TAX"),
        label: withWording(record?.label, language, form.name),
        rate,
        kind: form.kind,
        note: withWording(record?.note, language, form.note),
        applyOnTop: form.applyOnTop,
      }),
    );
    if (saved) onClose();
  };

  return (
    <Dialog open={editing !== null} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell title={record ? t("Edit tax code") : t("New tax code")} contentClassName="sm:max-w-lg">
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <Field>
              <FieldLabel htmlFor="tax-code-name">
                {t("Name")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="tax-code-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                maxLength={200}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="tax-code-rate">
                {t("Rate (%)")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="tax-code-rate"
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.0001"
                value={form.rate}
                onChange={(e) => setForm({ ...form, rate: e.target.value })}
                required
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="tax-code-kind">{t("Kind")}</FieldLabel>
            <Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind: kind as TaxKind })}>
              <SelectTrigger id="tax-code-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TAX_KIND_LABELS) as TaxKind[]).map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {t(TAX_KIND_LABELS[kind])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="tax-code-note">{t("Note printed on documents")}</FieldLabel>
            <Textarea
              id="tax-code-note"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder={t("The legal wording for an exempt or reverse-charge line")}
              maxLength={2000}
              rows={2}
            />
          </Field>
          <SwitchField
            id="tax-code-on-top"
            label={t("Apply on top of earlier taxes")}
            checked={form.applyOnTop}
            onCheckedChange={(applyOnTop) => setForm({ ...form, applyOnTop })}
          />
          <DialogButtons busy={busy} isNew={!record} addLabel={t("Add tax code")} onClose={onClose} />
        </form>
      </FormDialogShell>
    </Dialog>
  );
}

function TaxGroupDialog({
  editing,
  codes,
  isDefault: wasDefault,
  onClose,
}: {
  editing: Editing<TaxGroup>;
  codes: TaxCode[];
  isDefault: boolean;
  onClose: () => void;
}) {
  const { language, wording } = useTaxSettings();
  const { busy, run } = useSaving();
  const record = editing?.record ?? null;
  const [form, setForm] = useState({ name: "", codes: [] as string[], isDefault: false });

  useEffect(() => {
    if (!editing) return;
    setForm({ name: wording(record?.label), codes: record?.codes ?? [], isDefault: wasDefault });
  }, [editing]); // re-fill only when the dialog opens on a record

  // Codes apply in the order they were picked, which matters for one applied on top of earlier taxes.
  const toggle = (id: string, checked: boolean) =>
    setForm((current) => ({
      ...current,
      codes: checked ? [...current.codes.filter((code) => code !== id), id] : current.codes.filter((code) => code !== id),
    }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    const saved = await run(() =>
      saveTaxGroup(
        { id: record?.id ?? createClientPublicId("TXG"), label: withWording(record?.label, language, form.name), codes: form.codes },
        { isDefault: form.isDefault },
      ),
    );
    if (saved) onClose();
  };

  return (
    <Dialog open={editing !== null} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell title={record ? t("Edit tax group") : t("New tax group")} contentClassName="sm:max-w-lg">
        <form className="space-y-4" onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="tax-group-name">
              {t("Name")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Input
              id="tax-group-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              maxLength={200}
            />
          </Field>
          <Field>
            <FieldLabel>{t("Tax codes")}</FieldLabel>
            <div className="grid gap-2 sm:grid-cols-2">
              {codes.map((code) => (
                <label key={code.id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <Checkbox
                    checked={form.codes.includes(code.id)}
                    onCheckedChange={(checked) => toggle(code.id, checked === true)}
                  />
                  <span className="truncate">{wording(code.label) || code.id}</span>
                </label>
              ))}
            </div>
          </Field>
          {/* The default is changed by making another group the default, never unset. */}
          <SwitchField
            id="tax-group-default"
            label={t("Business default")}
            checked={form.isDefault}
            disabled={wasDefault}
            onCheckedChange={(isDefault) => setForm({ ...form, isDefault })}
          />
          <DialogButtons busy={busy} isNew={!record} addLabel={t("Add tax group")} onClose={onClose} />
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
