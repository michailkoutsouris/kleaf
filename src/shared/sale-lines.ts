// The lines of a sale another record made by itself (an invoiced repair order, a returned rental,
// a sold vehicle). They carry that record's figures, its discount and taxes included, and took no
// stock of their own; some name no catalog item. The service keeps them so on an edit, and the
// sale's form shows the same.
import { roundMoney, type MoneyPrecision } from "./rounding";
import { lineAmount, spreadDiscount } from "./tax-engine";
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

/** What an edit says of a field: its own value, null included (no discount, the automatic tax group), or the stored one when it leaves the field out. */
export const sentOr = <T>(sent: T | undefined, stored: T | undefined) => (sent === undefined ? stored : sent);

/** Whether an edit leaves alone everything a stored line's figures come from, so that they stay as they are. */
export const keepsFigures = (stored: LineFigures, line: LineFigures) =>
  (line.catalogItemId || null) === (stored.catalogItemId || null) &&
  (line.quantity ?? stored.quantity) === stored.quantity &&
  (line.unitPrice ?? stored.unitPrice) === stored.unitPrice &&
  (sentOr(line.discountAmount, stored.discountAmount) ?? 0) === (stored.discountAmount ?? 0) &&
  (sentOr(line.taxGroupId, stored.taxGroupId) || null) === (stored.taxGroupId || null);

/** The discount each line of a repair order has on its sale: its own and its share of the order's, as the order taxed it. */
export function orderLineDiscounts(lines: readonly LineFigures[], orderDiscount: number | null, currency: MoneyPrecision): number[] {
  const amounts = lines.map((line) => lineAmount(line.quantity ?? 0, line.unitPrice ?? 0, line.discountAmount ?? 0, currency));
  const shares = spreadDiscount(amounts, orderDiscount ?? 0, currency);
  return lines.map((line, index) => roundMoney((line.discountAmount ?? 0) + shares[index]!, currency));
}
