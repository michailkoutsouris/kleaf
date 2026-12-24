import { Fragment, useState, type FormEvent, type ReactNode, useId } from "react";

import { Button } from "@/components/ui/button";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { Field, FieldError, FieldLabel, FieldToggle, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PencilIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { formatTaxRate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { saveCostsIncludeTax, savePricesIncludeTax, saveTaxCode, saveTaxGroup } from "./settings-storage";
import { pickWording, TAX_KINDS, wordingLanguage, type TaxCode, type TaxGroup, type TaxKind, type Wording } from "@/shared/tax-engine";
import { defineVocabulary } from "@/lib/vocabulary";
import { InsetList, CheckboxRow } from "@/components/ui/list";
import { useSave } from "@/hooks/use-save";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { taxCodeSchema, taxGroupSchema } from "./form-schemas";
import { PercentInput } from "@/components/ui/percent-input";

const TAX_KIND = defineVocabulary(TAX_KINDS.entries);
const CODE_MAX = maxLengths(taxCodeSchema);
const GROUP_MAX = maxLengths(taxGroupSchema);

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
 * seeded from the country preset at setup, and whether costs do, which the
 * Profit tab asks. Each save adds or replaces one code or group; sales already
 * saved keep the taxes they were saved with.
 */
export function TaxSettingsCard() {
  const { settings, pricesIncludeTax, costsIncludeTax, wording } = useTaxSettings();
  const [code, setCode] = useState<Editing<TaxCode>>(null);
  const [group, setGroup] = useState<Editing<TaxGroup>>(null);
  const codes = settings.taxCodes ?? [];
  const prices = useSave();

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
              disabled={prices.saving}
              onCheckedChange={(on) => void prices.save((atVersion) => savePricesIncludeTax(on, atVersion))}
            />
          </SettingsRow>
        </SettingsPanel>
      </SettingsSection>

      <SettingsSection title={t("Costs")}>
        <SettingsPanel>
          <SettingsRow
            title={t("Costs include tax")}
            description={t(
              "What you pay, as you type it: an item's cost, a supplier's price, the prices on an order and what a vehicle cost. After a change, an open order's total follows the next time you save it.",
            )}
          >
            <Switch
              aria-label={t("Costs include tax")}
              checked={costsIncludeTax}
              disabled={prices.saving}
              onCheckedChange={(on) => void prices.save((atVersion) => saveCostsIncludeTax(on, atVersion))}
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
            const traits = TAX_KINDS.entries[entry.kind];
            return (
              <SettingsRow
                key={entry.id}
                title={<WordingText wording={entry.label} fallback={entry.id} />}
                description={joined([
                  traits.chargesTax && formatTaxRate(entry.rate),
                  TAX_KIND.label(entry.kind),
                  traits.chargesTax && entry.applyOnTop && t("On top of earlier taxes"),
                  traits.printsNote && wording(entry.note) && <WordingText wording={entry.note} />,
                ])}
              >
                <IconActionButton aria-label={t("Edit {{name}}", { name: label })} onClick={() => setCode({ record: entry })}>
                  <PencilIcon />
                </IconActionButton>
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
                <IconActionButton aria-label={t("Edit {{name}}", { name: label })} onClick={() => setGroup({ record: entry })}>
                  <PencilIcon />
                </IconActionButton>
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
      {prices.conflictDialog}
    </>
  );
}

function TaxCodeDialog({ editing, onClose }: { editing: Editing<TaxCode>; onClose: () => void }) {
  const uid = useId();
  const { language, wording } = useTaxSettings();
  const { saving: busy, save: run, conflictDialog } = useSave();
  const record = editing?.record ?? null;
  const form = useFormErrors<"name" | "rate">();
  const { errors } = form;
  const [values, setValues] = useState({ name: "", rate: "", kind: "standard" as TaxKind, note: "", applyOnTop: false });

  useFormFill(editing !== null, [editing], () => {
    form.reset();
    setValues({
      name: wording(record?.label),
      rate: record ? String(record.rate) : "",
      kind: record?.kind ?? "standard",
      note: wording(record?.note),
      applyOnTop: record?.applyOnTop ?? false,
    });
  });

  const traits = TAX_KINDS.entries[values.kind];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(taxCodeSchema, {
      ...values,
      rate: traits.chargesTax ? values.rate : "0",
      note: traits.printsNote ? values.note : "",
    });
    if (!parsed) return;
    await run(
      (atVersion) =>
        saveTaxCode(
          {
            id: record?.id,
            label: withWording(record?.label, language, parsed.name),
            rate: traits.chargesTax ? parsed.rate : 0,
            kind: values.kind,
            note: traits.printsNote ? withWording(record?.note, language, parsed.note) : {},
            applyOnTop: traits.chargesTax ? values.applyOnTop : false,
          },
          atVersion,
        ),
      { onSaved: onClose, onReload: onClose },
    );
  };

  return (
    <>
    <FormDialogShell open={editing !== null} onClose={onClose} title={record ? t("Edit tax code") : t("New tax code")} fields={form.fields}>
      <div className="space-y-4">
        <div className={traits.chargesTax ? "grid gap-4 grid-cols-[minmax(0,1fr)_8rem]" : undefined}>
          <Field name="name">
            <FieldLabel htmlFor={`${uid}-tax-code-name`} required>
              {t("Name")}
            </FieldLabel>
            <Input
              id={`${uid}-tax-code-name`}
              value={values.name}
              onChange={(e) => {
                setValues((values) => ({ ...values, name: e.target.value }));
                form.clear("name");
              }}
              required
              maxLength={CODE_MAX.name}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-tax-code-name-error` : undefined}
            />
            {errors.name ? <FieldError id={`${uid}-tax-code-name-error`}>{errors.name}</FieldError> : null}
          </Field>
          {traits.chargesTax ? (
            <Field name="rate">
              <FieldLabel htmlFor={`${uid}-tax-code-rate`} required>
                {t("Rate")}
              </FieldLabel>
              <PercentInput
                id={`${uid}-tax-code-rate`}
                step="0.0001"
                value={values.rate}
                onChange={(e) => {
                  setValues((values) => ({ ...values, rate: e.target.value }));
                  form.clear("rate");
                }}
                required
                aria-invalid={errors.rate ? true : undefined}
                aria-describedby={errors.rate ? `${uid}-tax-code-rate-error` : undefined}
              />
              {errors.rate ? <FieldError id={`${uid}-tax-code-rate-error`}>{errors.rate}</FieldError> : null}
            </Field>
          ) : null}
        </div>
        <Field>
          <FieldLabel htmlFor={`${uid}-tax-code-kind`}>{t("Kind")}</FieldLabel>
          <Select
            value={values.kind}
            onValueChange={(kind) => {
              const next = kind as TaxKind;
              setValues((values) => ({ ...values, kind: next }));
              if (!TAX_KINDS.entries[next].chargesTax) form.clear("rate");
            }}
          >
            <SelectTrigger id={`${uid}-tax-code-kind`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TAX_KIND.options().map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {traits.printsNote ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-tax-code-note`}>{t("Note printed on documents")}</FieldLabel>
            <Textarea
              id={`${uid}-tax-code-note`}
              value={values.note}
              onChange={(e) => setValues((values) => ({ ...values, note: e.target.value }))}
              placeholder={t("The legal wording for an exempt or reverse-charge line")}
              maxLength={CODE_MAX.note}
              rows={2}
            />
          </Field>
        ) : null}
        {traits.chargesTax ? (
          <FieldToggle htmlFor={`${uid}-tax-code-on-top`} label={t("Apply on top of earlier taxes")}>
            <Switch
              id={`${uid}-tax-code-on-top`}
              checked={values.applyOnTop}
              onCheckedChange={(applyOnTop) => setValues((values) => ({ ...values, applyOnTop }))}
            />
          </FieldToggle>
        ) : null}
      </div>
      <FormDialogFooter cancel="Cancel" busy={busy}>
        <SaveButton isNew={!record} onClick={submit} loading={busy}>
          {record ? t("Save changes") : t("Add tax code")}
        </SaveButton>
      </FormDialogFooter>
    </FormDialogShell>
    {conflictDialog}
    </>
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
  const { saving: busy, save: run, conflictDialog } = useSave();
  const record = editing?.record ?? null;
  const form = useFormErrors<"name">();
  const nameError = form.errors.name;
  const [values, setValues] = useState({ name: "", codes: [] as string[], isDefault: false });

  useFormFill(editing !== null, [editing], () => {
    form.reset();
    setValues({ name: wording(record?.label), codes: record?.codes ?? [], isDefault: wasDefault });
  });

  // Codes apply in the order they were picked, which matters for one applied on top of earlier taxes.
  const toggle = (id: string, checked: boolean) =>
    setValues((current) => ({
      ...current,
      codes: checked ? [...current.codes.filter((code) => code !== id), id] : current.codes.filter((code) => code !== id),
    }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(taxGroupSchema, values);
    if (!parsed) return;
    await run(
      (atVersion) =>
        saveTaxGroup(
          { id: record?.id, label: withWording(record?.label, language, parsed.name), codes: values.codes },
          { isDefault: values.isDefault },
          atVersion,
        ),
      { onSaved: onClose, onReload: onClose },
    );
  };

  return (
    <>
    <FormDialogShell open={editing !== null} onClose={onClose} title={record ? t("Edit tax group") : t("New tax group")} fields={form.fields}>
      <div className="space-y-4">
        <Field name="name">
          <FieldLabel htmlFor={`${uid}-tax-group-name`} required>
            {t("Name")}
          </FieldLabel>
          <Input
            id={`${uid}-tax-group-name`}
            value={values.name}
            onChange={(e) => {
              setValues((values) => ({ ...values, name: e.target.value }));
              form.clear("name");
            }}
            required
            maxLength={GROUP_MAX.name}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${uid}-tax-group-name-error` : undefined}
          />
          {nameError ? <FieldError id={`${uid}-tax-group-name-error`}>{nameError}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel>{t("Tax codes")}</FieldLabel>
          <InsetList>
            {codes.map((code) => (
              <CheckboxRow key={code.id} row checked={values.codes.includes(code.id)} onCheckedChange={(checked) => toggle(code.id, checked)}>
                {wording(code.label) || code.id}
              </CheckboxRow>
            ))}
          </InsetList>
        </Field>
        {/* The default is changed by making another group the default, never unset. */}
        <FieldToggle htmlFor={`${uid}-tax-group-default`} label={t("Business default")}>
          <Switch
            id={`${uid}-tax-group-default`}
            checked={values.isDefault}
            disabled={wasDefault}
            onCheckedChange={(isDefault) => setValues((values) => ({ ...values, isDefault }))}
          />
        </FieldToggle>
      </div>
      <FormDialogFooter cancel="Cancel" busy={busy}>
        <SaveButton isNew={!record} onClick={submit} loading={busy}>
          {record ? t("Save changes") : t("Add tax group")}
        </SaveButton>
      </FormDialogFooter>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
