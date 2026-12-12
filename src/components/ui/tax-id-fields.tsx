import { useId } from "react";

import { Field, FieldLabel, FieldRow, FieldWarning } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { taxIdLabel, taxIdWarning } from "@/lib/tax-id-warning";
import { TAX_IDENTITY_MAX } from "@/shared/field-limits";

/**
 * A party's tax ID and tax office, as customers and suppliers have them.
 * The tax ID is saved as typed: a number that fails the country's check
 * only warns under the field.
 */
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
  const warning = taxIdWarning(country, taxId);
  return (
    <FieldRow>
      <Field>
        <FieldLabel htmlFor={`${uid}-taxId`}>{taxIdLabel(country)}</FieldLabel>
        <Input
          id={`${uid}-taxId`}
          value={taxId}
          onChange={(e) => onChange({ taxId: e.target.value })}
          placeholder={t("Enter tax ID")}
          maxLength={TAX_IDENTITY_MAX.taxId}
          aria-describedby={warning ? `${uid}-taxId-warning` : undefined}
        />
        {warning && <FieldWarning id={`${uid}-taxId-warning`}>{warning}</FieldWarning>}
      </Field>

      <Field>
        <FieldLabel htmlFor={`${uid}-taxOffice`}>{t("Tax Office")}</FieldLabel>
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
