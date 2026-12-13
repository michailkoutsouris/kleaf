import { useId } from "react";

import { Field, FieldLabel, FieldRow, FieldWarning } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { taxIdLabel, taxIdWarning } from "@/lib/tax-id-warning";
import { TAX_IDENTITY_MAX } from "@/shared/field-limits";

/**
 * THE tax-ID field: the country preset's label, the limit every record shares,
 * and a warning under it when the number fails the country's check. The tax ID
 * is saved as typed; the warning never blocks a save.
 */
export function TaxIdField({
  country,
  value,
  onChange,
}: {
  /** The country (any country input) whose label and check the tax ID takes. */
  country: string | null | undefined;
  value: string;
  onChange: (value: string) => void;
}) {
  const uid = useId();
  const warning = taxIdWarning(country, value);
  return (
    <Field>
      <FieldLabel htmlFor={`${uid}-taxId`}>{taxIdLabel(country)}</FieldLabel>
      <Input
        id={`${uid}-taxId`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("Enter tax ID")}
        maxLength={TAX_IDENTITY_MAX.taxId}
        aria-describedby={warning ? `${uid}-taxId-warning` : undefined}
      />
      {warning && <FieldWarning id={`${uid}-taxId-warning`}>{warning}</FieldWarning>}
    </Field>
  );
}

/** A party's tax ID and tax office, as customers and suppliers have them. */
export function TaxIdFields({
  country,
  taxId,
  taxOffice,
  onChange,
}: {
  /** The party's country (alpha-3), whose check the tax ID is held to. */
  country: string;
  taxId: string;
  taxOffice: string;
  onChange: (patch: { taxId?: string; taxOffice?: string }) => void;
}) {
  const uid = useId();
  return (
    <FieldRow>
      <TaxIdField country={country} value={taxId} onChange={(value) => onChange({ taxId: value })} />
      <Field>
        <FieldLabel htmlFor={`${uid}-taxOffice`}>{t("Tax office")}</FieldLabel>
        <Input
          id={`${uid}-taxOffice`}
          value={taxOffice}
          onChange={(e) => onChange({ taxOffice: e.target.value })}
          placeholder={t("Enter tax office")}
          maxLength={TAX_IDENTITY_MAX.taxOffice}
        />
      </Field>
    </FieldRow>
  );
}
