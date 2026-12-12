/**
 * How a vehicle is named wherever one is shown: year, make and model, or ""
 * when none is recorded. Each surface adds its own fallback (the plate, the
 * id, or a word in its language); the service stores no wording of its own.
 */
export function vehicleHeadline(vehicle: { make?: string | null; model?: string | null; year?: number | null } | null | undefined): string {
  if (!vehicle) return "";
  return [vehicle.year ? String(vehicle.year) : "", vehicle.make, vehicle.model]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}
