import { VEHICLE_COLORS } from "./vehicle-data";

/** A vehicle's paint as a dot: the one place a colour is the data, not a status. */
export const VehicleColorSwatch = ({ color }: { color?: string | null }) => {
  const name = color?.trim().toLowerCase();
  const entry = VEHICLE_COLORS.find((candidate) => candidate.value.toLowerCase() === name);
  if (!entry) return null;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3.5 shrink-0 rounded-full border"
      style={{ background: entry.hex, borderColor: entry.border ?? "transparent" }}
    />
  );
};
