// An address on one line, the one way every surface writes it: a record's
// header, the documents' parties and a delivery note's loading and unloading
// places. "street number, postal code city, region, country", each part left
// out when it is not known; a caller passes only the parts it shows.

const clean = (value?: string | null) => String(value ?? "").trim();

/** The street and its number, "Ermou 12": the business profile keeps them apart. */
export const streetLine = (street?: string | null, number?: string | null) =>
  [clean(street), clean(number)].filter(Boolean).join(" ");

export function formatAddress(fields: {
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
}): string {
  const locality = [clean(fields.postalCode), clean(fields.city)].filter(Boolean).join(" ");
  return [clean(fields.address), locality, clean(fields.region), clean(fields.country)].filter(Boolean).join(", ");
}
