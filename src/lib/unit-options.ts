import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { CATALOG_UNITS, DEFAULT_UNIT, findUnit, INVENTORY_UNITS, type UnitCode } from "@/shared/units";

interface UnitOption {
  value: string;
  labelKey: string;
}

/** Each unit code's name in the window (a t() key). */
const UNIT_LABEL_KEYS: Record<UnitCode, string> = {
  pcs: "Pieces",
  kg: "Kilograms",
  g: "Grams",
  l: "Liters",
  ml: "Milliliters",
  m: "Meters",
  cm: "Centimeters",
  box: "Box",
  pack: "Pack",
  set: "Set",
  hour: "Hours",
  day: "Days",
  night: "Nights",
  service: "Services",
  session: "Sessions",
  guest: "Guests",
  vehicle: "Vehicles",
};

const option = (code: UnitCode): UnitOption => ({ value: code, labelKey: UNIT_LABEL_KEYS[code] });

export const getInventoryUnitOptions = (): UnitOption[] => INVENTORY_UNITS.map(option);

// A vehicle sale's line is the only "vehicle" one: no catalog entry is sold by the vehicle.
export const getCatalogUnitOptions = (): UnitOption[] => CATALOG_UNITS.filter((code) => code !== "vehicle").map(option);

export const normalizeInventoryUnitValue = (value: string | null | undefined, fallback = DEFAULT_UNIT) =>
  findUnit(value, INVENTORY_UNITS) ?? (value?.trim() || fallback);

export const normalizeCatalogUnitValue = (value: string | null | undefined, fallback = DEFAULT_UNIT) =>
  findUnit(value) ?? (value?.trim() || fallback);

/** The options, with a unit the owner typed that is not a code kept first. */
export const getUnitSelectOptions = (options: UnitOption[], currentValue?: string | null) => {
  const current = currentValue?.trim();
  if (!current || options.some((entry) => entry.value === findUnit(current))) return options;
  return [{ value: current, labelKey: current }, ...options];
};

export const formatUnitLabel = (value: string | null | undefined) => {
  const code = findUnit(value);
  return code ? t(UNIT_LABEL_KEYS[code]) : value?.trim() || "";
};

/** An amount of a unit, as stock figures show it: "12 Pieces". */
export const formatQuantity = (
  value: number,
  unit: string | null | undefined,
  options?: Intl.NumberFormatOptions,
) => {
  const label = formatUnitLabel(unit);
  const formatted = formatNumber(value, options);
  return label ? `${formatted} ${label}` : formatted;
};

/** A signed quantity with its unit ("+5 Pieces", "-3 Pieces", "0 Pieces"), for variances. */
export const formatSignedQuantity = (value: number, unit: string | null | undefined) =>
  formatQuantity(value, unit, { signDisplay: "exceptZero" });
