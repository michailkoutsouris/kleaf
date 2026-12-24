// The lines of a sale another record made by itself (an invoiced repair order, a returned rental,
// a sold vehicle). They carry that record's figures, its discount and taxes included, and took no
// stock of their own; some name no catalog item. The service keeps them so on an edit, and the
// sale's form shows the same.
import type { SaleSourceType } from "./vocabularies";

const RECORD_SALE_SOURCES: readonly SaleSourceType[] = ["repair_order", "rental_agreement", "vehicle_sales_listing"];

/** Whether another record made the sale, with lines of its own. A quote's sale has the lines a person sells. */
export const isRecordSale = (sale: { sourceType?: SaleSourceType | null }) => sale.sourceType != null && RECORD_SALE_SOURCES.includes(sale.sourceType);

interface LineFigures {
  catalogItemId?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  discountAmount?: number | null;
  taxGroupId?: string | null;
}

/** Whether an edit leaves alone everything a stored line's figures come from, so that they stay as they are. */
export const keepsFigures = (stored: LineFigures, line: LineFigures) =>
  (line.catalogItemId || null) === (stored.catalogItemId || null) &&
  (line.quantity ?? stored.quantity) === stored.quantity &&
  (line.unitPrice ?? stored.unitPrice) === stored.unitPrice &&
  (line.discountAmount ?? 0) === (stored.discountAmount ?? 0) &&
  (line.taxGroupId || stored.taxGroupId || null) === (stored.taxGroupId || null);
