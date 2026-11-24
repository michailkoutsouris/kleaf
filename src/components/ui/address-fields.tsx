import { CountryDropdown } from "@/components/ui/country-dropdown";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";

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
    maxLength: number,
  ) => (
    <Field>
      <FieldLabel htmlFor={`${idPrefix}-${field}`}>{label}</FieldLabel>
      <Input
        id={`${idPrefix}-${field}`}
        value={value[field] ?? ""}
        onChange={(event) => onChange({ [field]: event.target.value })}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
      />
    </Field>
  );

  return (
    <div className="space-y-4">
      {text("address", t("Address"), t("Enter street address"), 255)}
      <div className="grid gap-4 md:grid-cols-2">
        {text("city", t("City"), t("Enter city"), 100)}
        {text("postalCode", t("Postal Code"), t("Enter postal code"), 20)}
        {value.region !== undefined ? text("region", t("Region"), t("Enter region"), 100) : null}
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-country`}>{t("Country")}</FieldLabel>
          <CountryDropdown
            id={`${idPrefix}-country`}
            defaultValue={value.country}
            allowClear={!countryRequired}
            disabled={disabled}
            onChange={(country) => onChange({ country: country?.alpha3 ?? "" })}
          />
        </Field>
      </div>
    </div>
  );
}
