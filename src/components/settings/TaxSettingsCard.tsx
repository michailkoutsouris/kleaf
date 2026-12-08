import { Fragment, useState, type FormEvent, type ReactNode, useId } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel, FieldToggle, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PencilIcon, PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { createClientPublicId } from "@/lib/storage";
import { savePricesIncludeTax, saveTaxCode, saveTaxGroup } from "@/lib/taxes-storage";
import { pickWording, TAX_KIND_LABELS, wordingLanguage, type TaxCode, type TaxGroup, type TaxKind, type Wording } from "@/shared/tax-engine";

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
          <Button variant="ghost" onClick={() => setCode({ record: null })}>
            <PlusIcon />
            {t("Add tax code")}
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
                  <PencilIcon />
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
          <Button variant="ghost" onClick={() => setGroup({ record: null })}>
            <PlusIcon />
            {t("Add tax group")}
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
                  <PencilIcon />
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
    <FieldToggle htmlFor={id} label={label}>
      <Switch id={id} {...props} />
    </FieldToggle>
  );
}

function DialogButtons({ busy, isNew, addLabel, onClose, onSubmit }: { busy: boolean; isNew: boolean; addLabel: string; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  return (
    <FormDialogFooter>
      <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
        <XIcon />
        {t("Cancel")}
      </Button>
      <Button type="submit" onClick={onSubmit} loading={busy}>
        {isNew ? <PlusIcon /> : <FloppyDiskIcon />}
        {isNew ? addLabel : t("Save changes")}
      </Button>
    </FormDialogFooter>
  );
}

function TaxCodeDialog({ editing, onClose }: { editing: Editing<TaxCode>; onClose: () => void }) {
  const uid = useId();
  const { language, wording } = useTaxSettings();
  const { busy, run } = useSaving();
  const record = editing?.record ?? null;
  const fields = useFieldRegistry();
  const [form, setForm] = useState({ name: "", rate: "", kind: "standard" as TaxKind, note: "", applyOnTop: false });
  const [errors, setErrors] = useState<{ name?: string; rate?: string }>({});

  useFormFill(editing !== null, [editing], () => {
    setErrors({});
    setForm({
      name: wording(record?.label),
      rate: record ? String(record.rate) : "",
      kind: record?.kind ?? "standard",
      note: wording(record?.note),
      applyOnTop: record?.applyOnTop ?? false,
    });
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const rate = Number(form.rate);
    const refused = {
      name: form.name.trim() ? undefined : t("Name is required"),
      rate: form.rate.trim() !== "" && Number.isFinite(rate) && rate >= 0 && rate <= 100 ? undefined : t("Rate must be between 0 and 100"),
    };
    setErrors(refused);
    if (refused.name || refused.rate) {
      fields.focusFirstInvalid(refused);
      return;
    }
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
    <FormDialogShell open={editing !== null} onClose={onClose} title={record ? t("Edit tax code") : t("New tax code")} fields={fields}>
      <div className="space-y-4">
        <div className="grid gap-4 grid-cols-[minmax(0,1fr)_8rem]">
          <Field name="name">
            <FieldLabel htmlFor={`${uid}-tax-code-name`}>
              {t("Name")} <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <Input
              id={`${uid}-tax-code-name`}
              value={form.name}
              onChange={(e) => {
                setForm((form) => ({ ...form, name: e.target.value }));
                if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
              }}
              required
              maxLength={200}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-tax-code-name-error` : undefined}
            />
            {errors.name ? <FieldError id={`${uid}-tax-code-name-error`}>{errors.name}</FieldError> : null}
          </Field>
          <Field name="rate">
            <FieldLabel htmlFor={`${uid}-tax-code-rate`}>
              {t("Rate (%)")} <span className="kleaf-dialog-required">*</span>
            </FieldLabel>
            <Input
              id={`${uid}-tax-code-rate`}
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step="0.0001"
              value={form.rate}
              onChange={(e) => {
                setForm((form) => ({ ...form, rate: e.target.value }));
                if (errors.rate) setErrors((current) => ({ ...current, rate: undefined }));
              }}
              required
              aria-invalid={errors.rate ? true : undefined}
              aria-describedby={errors.rate ? `${uid}-tax-code-rate-error` : undefined}
            />
            {errors.rate ? <FieldError id={`${uid}-tax-code-rate-error`}>{errors.rate}</FieldError> : null}
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={`${uid}-tax-code-kind`}>{t("Kind")}</FieldLabel>
          <Select value={form.kind} onValueChange={(kind) => setForm((form) => ({ ...form, kind: kind as TaxKind }))}>
            <SelectTrigger id={`${uid}-tax-code-kind`}>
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
          <FieldLabel htmlFor={`${uid}-tax-code-note`}>{t("Note printed on documents")}</FieldLabel>
          <Textarea
            id={`${uid}-tax-code-note`}
            value={form.note}
            onChange={(e) => setForm((form) => ({ ...form, note: e.target.value }))}
            placeholder={t("The legal wording for an exempt or reverse-charge line")}
            maxLength={2000}
            rows={2}
          />
        </Field>
        <SwitchField
          id={`${uid}-tax-code-on-top`}
          label={t("Apply on top of earlier taxes")}
          checked={form.applyOnTop}
          onCheckedChange={(applyOnTop) => setForm((form) => ({ ...form, applyOnTop }))}
        />
      </div>
      <DialogButtons busy={busy} isNew={!record} addLabel={t("Add tax code")} onClose={onClose} onSubmit={submit} />
    </FormDialogShell>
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
  const uid = useId();
  const { language, wording } = useTaxSettings();
  const { busy, run } = useSaving();
  const record = editing?.record ?? null;
  const fields = useFieldRegistry();
  const [form, setForm] = useState({ name: "", codes: [] as string[], isDefault: false });
  const [nameError, setNameError] = useState<string>();

  useFormFill(editing !== null, [editing], () => {
    setNameError(undefined);
    setForm({ name: wording(record?.label), codes: record?.codes ?? [], isDefault: wasDefault });
  });

  // Codes apply in the order they were picked, which matters for one applied on top of earlier taxes.
  const toggle = (id: string, checked: boolean) =>
    setForm((current) => ({
      ...current,
      codes: checked ? [...current.codes.filter((code) => code !== id), id] : current.codes.filter((code) => code !== id),
    }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setNameError(t("Name is required"));
      fields.focus("name");
      return;
    }
    const saved = await run(() =>
      saveTaxGroup(
        { id: record?.id ?? createClientPublicId("TXG"), label: withWording(record?.label, language, form.name), codes: form.codes },
        { isDefault: form.isDefault },
      ),
    );
    if (saved) onClose();
  };

  return (
    <FormDialogShell open={editing !== null} onClose={onClose} title={record ? t("Edit tax group") : t("New tax group")} fields={fields}>
      <div className="space-y-4">
        <Field name="name">
          <FieldLabel htmlFor={`${uid}-tax-group-name`}>
            {t("Name")} <span className="kleaf-dialog-required">*</span>
          </FieldLabel>
          <Input
            id={`${uid}-tax-group-name`}
            value={form.name}
            onChange={(e) => {
              setForm((form) => ({ ...form, name: e.target.value }));
              setNameError(undefined);
            }}
            required
            maxLength={200}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${uid}-tax-group-name-error` : undefined}
          />
          {nameError ? <FieldError id={`${uid}-tax-group-name-error`}>{nameError}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel>{t("Tax codes")}</FieldLabel>
          <div className="grid gap-2 grid-cols-2">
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
          id={`${uid}-tax-group-default`}
          label={t("Business default")}
          checked={form.isDefault}
          disabled={wasDefault}
          onCheckedChange={(isDefault) => setForm((form) => ({ ...form, isDefault }))}
        />
      </div>
      <DialogButtons busy={busy} isNew={!record} addLabel={t("Add tax group")} onClose={onClose} onSubmit={submit} />
    </FormDialogShell>
  );
}
