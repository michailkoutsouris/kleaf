// The service stores no words about what made a record by itself (a sale a
// quote became, an order the low-stock run drafted, a stock movement a repair
// order took): only the source's kind and id. The window words it here, in
// the window's language, wherever the record's note shows.
import { t } from "@/lib/i18n";
import type { RecordSourceType, StockReferenceType } from "@/shared/vocabularies";

/** A record as the service sends it: the owner's note, and what made it (a stored type and, when it has one, its public id). */
export interface SourcedRecord {
  notes?: string | null;
  sourceType?: RecordSourceType | null;
  sourceId?: string | null;
}

// Null: a source with nothing worth saying (the owner's own entry, a count, a transfer).
const WORDING: Readonly<Record<RecordSourceType, ((id: string) => string) | null>> = {
  // A sale's source (customer_sales.source_type).
  quote: (id) => t("From quote {{id}}", { id }),
  repair_order: (id) => t("Repair order {{id}}", { id }),
  rental_agreement: (id) => t("Rental {{id}}", { id }),
  vehicle_sales_listing: (id) => t("Vehicle sale {{id}}", { id }),
  // An order's source (purchase_orders.source_type).
  auto_replenishment: () => t("Auto-replenishment draft"),
  // A stock movement's source (its reference type, see stockMovementSource).
  customer_sale: () => t("Customer sale"),
  customer_sale_reversal: () => t("Customer sale reversal"),
  customer_return: () => t("Return from a customer"),
  purchase_order: () => t("Purchase order receipt"),
  import: () => t("Opening stock"),
  initial_stock: () => t("Initial stock"),
  reversal: () => t("History reversal"),
  manual: null,
  stock_count: null,
  transfer: null,
};

/** The record's source worded in the window's language, or undefined when it has none worth saying. */
export const describeRecordSource = ({ sourceType, sourceId }: SourcedRecord): string | undefined =>
  sourceType ? WORDING[sourceType]?.(sourceId ?? "") : undefined;

/** What a record shows as its note (tables, details, search, CSV): the owner's own, else its source worded. */
export const recordNote = (record: SourcedRecord): string | undefined =>
  record.notes?.trim() || describeRecordSource(record);

/**
 * A stock movement's source: its reference, except that goods of a sale coming
 * back are a customer's return, any other movement of a sale coming in is the
 * sale's reversal, and an initial movement entered with
 * an item (not imported) is its initial stock.
 */
export const stockMovementSource = (movement: {
  referenceType?: StockReferenceType | null;
  referenceId?: string | null;
  movementType: string;
  direction: "in" | "out";
}): SourcedRecord => {
  const { referenceType: sourceType, referenceId: sourceId } = movement;
  if ((movement.movementType === "return" || movement.movementType === "damaged") && (sourceType === "customer_sale" || sourceType === "repair_order")) return { sourceType: "customer_return", sourceId };
  if (sourceType === "customer_sale" && movement.direction === "in") return { sourceType: "customer_sale_reversal", sourceId };
  if (movement.movementType === "initial" && sourceType !== "import") return { sourceType: "initial_stock", sourceId };
  return { sourceType, sourceId };
};
