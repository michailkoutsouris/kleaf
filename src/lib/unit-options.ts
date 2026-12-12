import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { DEFAULT_UNIT } from "@/shared/units";

interface UnitOption {
  value: string;
  labelKey: string;
  aliases: string[];
}

const INVENTORY_UNIT_OPTIONS: UnitOption[] = [
  { value: DEFAULT_UNIT, labelKey: "Pieces", aliases: ["pcs", "piece", "pieces", "τεμ", "τεμ."] },
  { value: "kg", labelKey: "Kilograms", aliases: ["kg", "kgs", "kilogram", "kilograms", "κιλο", "κιλά"] },
  { value: "g", labelKey: "Grams", aliases: ["g", "gr", "gram", "grams", "γραμ", "γραμμάρια"] },
  { value: "l", labelKey: "Liters", aliases: ["l", "lt", "liter", "liters", "λίτρο", "λίτρα"] },
  { value: "ml", labelKey: "Milliliters", aliases: ["ml", "milliliter", "milliliters", "χιλ", "χιλιοστόλιτρα"] },
  { value: "m", labelKey: "Meters", aliases: ["m", "meter", "meters", "μέτρο", "μέτρα"] },
  { value: "cm", labelKey: "Centimeters", aliases: ["cm", "centimeter", "centimeters", "εκατοστό", "εκατοστά"] },
  { value: "box", labelKey: "Box", aliases: ["box", "boxes", "κουτί", "κουτιά"] },
  { value: "pack", labelKey: "Pack", aliases: ["pack", "packs", "πακέτο", "πακέτα"] },
  { value: "set", labelKey: "Set", aliases: ["set", "sets", "σετ"] },
];

const CATALOG_ONLY_UNIT_OPTIONS: UnitOption[] = [
  { value: "hour", labelKey: "Hours", aliases: ["hour", "hours", "ώρα", "ώρες"] },
  { value: "day", labelKey: "Days", aliases: ["day", "days", "ημέρα", "ημέρες"] },
  { value: "night", labelKey: "Nights", aliases: ["night", "nights", "διανυκτ", "διανυκτέρευση", "διανυκτερεύσεις"] },
  { value: "service", labelKey: "Services", aliases: ["service", "services", "υπηρ", "υπηρεσία", "υπηρεσίες"] },
  { value: "session", labelKey: "Sessions", aliases: ["session", "sessions", "συνεδρία", "συνεδρίες"] },
  { value: "guest", labelKey: "Guests", aliases: ["guest", "guests", "άτομο", "άτομα", "επισκέπτης", "επισκέπτες"] },
];

const toToken = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/\./g, "");

const findUnitOption = (
  value: string | null | undefined,
  options: UnitOption[],
) => {
  const token = value ? toToken(value) : "";
  if (!token) {
    return null;
  }
  return (
    options.find(
      (option) =>
        toToken(option.value) === token ||
        option.aliases.some((alias) => toToken(alias) === token),
    ) ?? null
  );
};

export const getInventoryUnitOptions = () => INVENTORY_UNIT_OPTIONS;

export const getCatalogUnitOptions = () => [
  ...INVENTORY_UNIT_OPTIONS,
  ...CATALOG_ONLY_UNIT_OPTIONS,
];

export const normalizeInventoryUnitValue = (
  value: string | null | undefined,
  fallback = DEFAULT_UNIT,
) => findUnitOption(value, INVENTORY_UNIT_OPTIONS)?.value ?? (value?.trim() || fallback);

export const normalizeCatalogUnitValue = (
  value: string | null | undefined,
  fallback = DEFAULT_UNIT,
) => findUnitOption(value, getCatalogUnitOptions())?.value ?? (value?.trim() || fallback);

export const getUnitSelectOptions = (
  options: UnitOption[],
  currentValue?: string | null,
) => {
  const normalizedCurrent = currentValue?.trim();
  const currentOption = findUnitOption(normalizedCurrent, options);
  if (!normalizedCurrent || currentOption) {
    return options;
  }
  return [
    {
      value: normalizedCurrent,
      labelKey: normalizedCurrent,
      aliases: [normalizedCurrent],
    },
    ...options,
  ];
};

export const formatUnitLabel = (value: string | null | undefined) => {
  const option = findUnitOption(value, getCatalogUnitOptions());
  if (option) {
    return t(option.labelKey);
  }
  return value?.trim() || "";
};

/** An amount of a unit, as stock figures show it: "12 Pieces". */
export const formatQuantity = (value: number, unit: string | null | undefined) => `${formatNumber(value)} ${formatUnitLabel(unit)}`;
