// A customer's running totals: what they bought in all, how often, and the group that puts them in.
import { eq } from "drizzle-orm";

import { deriveCustomerSegment } from "../../../src/shared/customer-segments";
import { roundMoney } from "../../../src/shared/rounding";
import type { LocalDb } from "./database";
import { NEXT_VERSION } from "./mutations";
import { customers, type Customer } from "./schema";

/**
 * Adds a sale's amount and visit to the customer's running totals (negative to
 * take them off); a sale that is added or edited also sets the last purchase
 * date. What came back of a sale takes its amount off, but not the visit.
 * The sale handlers, returns and the History undo of either all run this, so a
 * save and its undo change the same fields.
 */
export function applyCustomerDelta(
  db: LocalDb,
  customer: Customer | null | undefined,
  amountDelta: number,
  visitDelta: number,
  saleDate?: string | null,
  currency?: string | null,
) {
  if (!customer) return;
  const totalPurchases = roundMoney(Math.max(0, (customer.totalPurchases ?? 0) + amountDelta), currency);
  const totalVisits = Math.max(0, (customer.totalVisits ?? 0) + visitDelta);
  db
    .update(customers)
    .set({
      totalPurchases,
      totalVisits,
      averagePurchaseValue: totalVisits > 0 ? roundMoney(totalPurchases / totalVisits, currency) : 0,
      lastPurchaseDate: visitDelta >= 0 && saleDate ? saleDate : customer.lastPurchaseDate,
      customerSegment: deriveCustomerSegment(totalPurchases, totalVisits),
      version: NEXT_VERSION, updatedAt: Date.now(),
    })
    .where(eq(customers.id, customer.id))
    .run();
}
