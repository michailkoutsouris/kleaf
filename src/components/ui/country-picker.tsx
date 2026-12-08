import * as React from "react";
import { countries } from "country-data-list";

import { CountryFlag } from "@/components/ui/country-flag";
import { EntityPicker, type EntityPickerProps } from "@/components/ui/entity-picker";
import { getLanguage, t } from "@/lib/i18n";
import { formatCountryDisplayName, getCountrySearchAliases, normalizeCountryToAlpha3 } from "@/shared/country";

type Country = {
  alpha2: string;
  alpha3: string;
  emoji?: string;
  ioc: string;
  name: string;
  status: string;
};

const COUNTRIES: Country[] = Array.from(
  new Map(
    countries.all
      .filter(
        (country: Country) =>
          Boolean(country.alpha2) &&
          Boolean(country.alpha3) &&
          Boolean(country.name) &&
          Boolean(country.emoji) &&
          country.status !== "deleted" &&
          country.ioc !== "PRK",
      )
      .map((country: Country) => [country.alpha3, country] as const),
  ).values(),
);

type CountryPickerProps = Omit<EntityPickerProps, "options" | "searchPlaceholder" | "emptyLabel">;

/**
 * Picks a country: its value is the ISO alpha-3 code (a legacy name such as
 * "Ελλάδα" reads as its code), its names follow the interface language and
 * stay searchable by their English and local aliases.
 */
export function CountryPicker({ value, placeholder, ...props }: CountryPickerProps) {
  const language = getLanguage(); // memo key: names follow the interface language
  const options = React.useMemo(
    () =>
      COUNTRIES.map((country) => ({
        value: country.alpha3,
        label: formatCountryDisplayName(country.alpha3) || country.name,
        keywords: [country.alpha2, ...getCountrySearchAliases(country.alpha2)],
        leftAdornment: <CountryFlag code={country.alpha2} />,
      })),
    [language],
  );
  return (
    <EntityPicker
      {...props}
      options={options}
      value={normalizeCountryToAlpha3(value) ?? ""}
      placeholder={placeholder ?? t("Select a country")}
      searchPlaceholder={t("Search country")}
      emptyLabel={t("No country found")}
    />
  );
}
