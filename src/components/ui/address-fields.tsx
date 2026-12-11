import { CountryPicker } from "@/components/ui/country-picker";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { ADDRESS_MAX } from "@/shared/field-limits";

export interface AddressFieldsValue {
  address: string;
  city: string;
  postalCode: string;
  /** Shown only when the record has a region (locations do, customers don't). */
  region?: string;
  /** ISO 3166 alpha-3 code. */
  country: string;
}

interface AddressFieldsProps {
  idPrefix: string;
  value: AddressFieldsValue;
  onChange: (patch: Partial<AddressFieldsValue>) => void;
  countryRequired?: boolean;
  disabled?: boolean;
}

/** Plain address fields, typed by hand. Nothing is looked up online. */
export function AddressFields({
  idPrefix,
  value,
  onChange,
  countryRequired = false,
  disabled = false,
}: AddressFieldsProps) {
  const text = (
    field: "address" | "city" | "postalCode" | "region",
    label: string,
    placeholder: string,
  ) => (
    <Field>
      <FieldLabel htmlFor={`${idPrefix}-${field}`}>{label}</FieldLabel>
      <Input
        id={`${idPrefix}-${field}`}
        value={value[field] ?? ""}
        onChange={(event) => onChange({ [field]: event.target.value })}
        placeholder={placeholder}
        maxLength={ADDRESS_MAX[field]}
        disabled={disabled}
      />
    </Field>
  );

  return (
    <div className="space-y-4">
      {text("address", t("Address"), t("Enter street address"))}
      <FieldRow>
        {text("city", t("City"), t("Enter city"))}
        {text("postalCode", t("Postal code"), t("Enter postal code"))}
        {value.region !== undefined ? text("region", t("Region"), t("Enter region")) : null}
        <CountryPicker
          id={`${idPrefix}-country`}
          label={t("Country")}
          value={value.country}
          clearable={!countryRequired}
          disabled={disabled}
          onChange={(country) => onChange({ country })}
        />
      </FieldRow>
    </div>
  );
}
