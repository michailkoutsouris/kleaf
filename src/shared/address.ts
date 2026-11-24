import { formatCountryDisplayName, type CountryLanguage } from "./country";

/**
 * A hand-typed address on one line, "street, postal code city, country name".
 * Empty when nothing but the country is known.
 */
export function formatAddressDisplay(
  fields: {
    address?: string | null;
    city?: string | null;
    postalCode?: string | null;
    country?: string | null;
  },
  language: CountryLanguage = "en",
) {
  const clean = (value?: string | null) => String(value ?? "").trim();
  const locality = [clean(fields.postalCode), clean(fields.city)].filter(Boolean).join(" ");
  const parts = [clean(fields.address), locality].filter(Boolean);
  if (parts.length === 0) return "";
  return [...parts, formatCountryDisplayName(clean(fields.country), language)]
    .filter(Boolean)
    .join(", ");
}
