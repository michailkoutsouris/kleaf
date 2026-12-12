/**
 * A hand-typed address on one line, "street, postal code city". Empty when
 * neither is known.
 */
export function formatAddressDisplay(fields: {
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
}) {
  const clean = (value?: string | null) => String(value ?? "").trim();
  const locality = [clean(fields.postalCode), clean(fields.city)].filter(Boolean).join(" ");
  return [clean(fields.address), locality].filter(Boolean).join(", ");
}
