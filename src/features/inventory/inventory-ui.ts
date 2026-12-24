import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarXIcon,
  PackageIcon,
  ShoppingCartIcon,
  StackMinusIcon,
  StackPlusIcon,
  WarningIcon,
} from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { SERIAL_STATUSES, STOCK_MOVEMENT_TYPES, TRACKING_MODES } from "@/shared/vocabularies";
import type { InventoryCategory } from "./inventory-storage";

/** How an item tracks its units. */
export const TRACKING_MODE = defineVocabulary(TRACKING_MODES.entries);

/** A serial unit's status. */
export const SERIAL_STATUS = defineVocabulary(SERIAL_STATUSES.entries);

// One chip per movement: its own glyph says the kind. Colour is kept for
// what is a loss (damaged, expired); the rest are neutral.
export const STOCK_MOVEMENT_TYPE = defineVocabulary(STOCK_MOVEMENT_TYPES.entries, {
  in: StackPlusIcon,
  out: StackMinusIcon,
  adjustment: ArrowClockwiseIcon,
  transfer_out: ArrowRightIcon,
  transfer_in: ArrowLeftIcon,
  sale: ShoppingCartIcon,
  return: ArrowCounterClockwiseIcon,
  damaged: WarningIcon,
  expired: CalendarXIcon,
  initial: PackageIcon,
});

// How much of an item is left: out at zero or below, low at or under a
// minimum above 0 (the service's lowStock flag), in otherwise. Badge, filter, export
// and the page's tiles all read this one rule.
export const STOCK_LEVEL = defineVocabulary(
  {
    in: { label: "In stock", tone: "neutral" },
    low: { label: "Low stock", tone: "warning" },
    out: { label: "Out of stock", tone: "danger" },
  },
  { out: WarningIcon },
);

export type StockLevel = (typeof STOCK_LEVEL.values)[number];

export const stockLevel = (item: { currentStock: number; lowStock?: boolean | null }): StockLevel =>
  item.currentStock <= 0 ? "out" : item.lowStock ? "low" : "in";

/** How a dialog names the item it acts on: "Brake pads (BP-1)". */
export const itemTitle = (item: { name: string; sku: string }) => `${item.name} (${item.sku})`;

/** Why an item tracked by serial or lot is not counted, in the words of the service's refusal. */
export const trackedNotCounted = (item: { name: string }) =>
  t('"{{item}}" is serial/lot-tracked: adjust it with a stock movement carrying serial/lot detail, not a count', { item: item.name });

/** The order categories list in, on the page and in every picker: their sort order, then by name. */
export const compareCategories = (left: InventoryCategory, right: InventoryCategory): number =>
  (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.name.localeCompare(right.name);

/** A serial unit's warranty status and formatted end date, or null when it carries no warranty. */
export const formatSerialWarranty = (serial: {
  warrantyUntil?: string | null;
  warrantyActive?: boolean | null;
}): string | null => {
  if (!serial.warrantyUntil) return null;
  const date = formatDate(serial.warrantyUntil);
  return serial.warrantyActive
    ? t("Warranty active until {{date}}", { date })
    : t("Warranty expired on {{date}}", { date });
};

/** Wording when a serial-register lookup finds no matching unit. */
export const SERIAL_NOT_FOUND = "Serial not found in the register" as const;
