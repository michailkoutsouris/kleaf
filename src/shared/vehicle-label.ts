/**
 * How a vehicle is named wherever one is shown: year, make and model, or ""
 * when none is recorded. Each surface adds its own fallback (the plate, the
 * id, or a word in its language); the service stores no wording of its own.
 */
/** The make stored for a vehicle no listed make fits (its model is typed): a code, so no surface shows it as a make. */
export const OTHER_MAKE = "other";

export function vehicleHeadline(vehicle: { make?: string | null; model?: string | null; year?: number | null } | null | undefined): string {
  if (!vehicle) return "";
  return [vehicle.year ? String(vehicle.year) : "", vehicle.make === OTHER_MAKE ? "" : vehicle.make, vehicle.model]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}
