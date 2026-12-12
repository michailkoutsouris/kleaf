import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  StackMinusIcon,
  StackPlusIcon,
  WarningIcon,
} from "@/components/ui/phosphor-icons";
import type { StockMovementType } from "@/shared/vocabularies";
import { defineVocabulary } from "@/lib/vocabulary";
import { INVENTORY_ITEM_STATUSES, STOCK_MOVEMENT_TYPES } from "@/shared/vocabularies";

// The common status is neutral: the accent is not spent on every row.
export const INVENTORY_ITEM_STATUS = defineVocabulary(INVENTORY_ITEM_STATUSES.entries);


// One chip per movement: its own glyph says the kind. Colour is kept for
// what is a loss (damaged, expired); the rest are neutral.
export const STOCK_MOVEMENT_TYPE = defineVocabulary(STOCK_MOVEMENT_TYPES.entries, { in: StackPlusIcon, out: StackMinusIcon, adjustment: ArrowClockwiseIcon, transfer_out: ArrowClockwiseIcon, transfer_in: ArrowClockwiseIcon, sale: StackMinusIcon, return: ArrowCounterClockwiseIcon, damaged: WarningIcon, expired: WarningIcon, initial: StackPlusIcon });

// How much of an item is left: out at zero or below, low at or under its
// minimum (the service's lowStock flag), in otherwise. Badge, filter, export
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

/** The movement types that add stock; the rest take it away. */
export const STOCK_IN_MOVEMENTS: readonly StockMovementType[] = ["in", "return", "initial", "transfer_in"];

/** How a dialog names the item it acts on: "Brake pads (BP-1)". */
export const itemTitle = (item: { name: string; sku: string }) => `${item.name} (${item.sku})`;
