import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  StackMinusIcon,
  StackPlusIcon,
  WarningIcon,
} from "@/components/ui/phosphor-icons";
import type { InventoryItemStatus, InventoryStockMovement } from "@/lib/storage";
import { defineVocabulary } from "@/lib/vocabulary";

// The common status is neutral: the accent is not spent on every row.
export const INVENTORY_ITEM_STATUS = defineVocabulary<InventoryItemStatus>({
  active: { label: "Active", tone: "neutral" },
  inactive: { label: "Inactive", tone: "neutral" },
});

type StockMovementType = InventoryStockMovement["movementType"];

// One chip per movement: its own glyph says the kind. Colour is kept for
// what is a loss (damaged, expired); the rest are neutral.
export const STOCK_MOVEMENT_TYPE = defineVocabulary<StockMovementType>({
  in: { label: "Stock In", tone: "neutral", icon: StackPlusIcon },
  out: { label: "Stock Out", tone: "neutral", icon: StackMinusIcon },
  adjustment: { label: "Adjustment", tone: "neutral", icon: ArrowClockwiseIcon },
  transfer_out: { label: "Transfer out", tone: "neutral", icon: ArrowClockwiseIcon },
  transfer_in: { label: "Transfer in", tone: "neutral", icon: ArrowClockwiseIcon },
  sale: { label: "Sale", tone: "neutral", icon: StackMinusIcon },
  return: { label: "Return", tone: "neutral", icon: ArrowCounterClockwiseIcon },
  damaged: { label: "Damaged", tone: "danger", icon: WarningIcon },
  expired: { label: "Expired", tone: "danger", icon: WarningIcon },
  initial: { label: "Initial", tone: "neutral", icon: StackPlusIcon },
});

/** The movement types that add stock; the rest take it away. */
export const STOCK_IN_MOVEMENTS: readonly StockMovementType[] = ["in", "return", "initial", "transfer_in"];
