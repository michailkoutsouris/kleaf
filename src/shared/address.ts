// An address on one line, the one way every surface writes it: a record's
// header, the documents' parties and a delivery note's loading and unloading
// places. "address, postal code city, region, country", each part left
// out when it is not known; a caller passes only the parts it shows.

/** The one address shape across customers, suppliers, locations and the business profile. */
export interface Address {
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  region?: string | null;
  country?: string | null;
}

const clean = (value?: string | null) => (value ?? "").trim();

export function formatAddress(fields: Address): string {
  const locality = [clean(fields.postalCode), clean(fields.city)].filter(Boolean).join(" ");
  return [clean(fields.address), locality, clean(fields.region), clean(fields.country)].filter(Boolean).join(", ");
}
