import type { Row } from "@tanstack/react-table";

import { isDiscreet } from "@/lib/formats";
import { normalizePhoneSearchToken } from "@/shared/phone";
import { searchKey } from "@/shared/search";

/* TanStack's built-in "arrIncludesSome" calls `.includes()` on the cell
   value, which is a SUBSTRING match for string cells — filtering for
   "active" also matches "inactive", "paid" matches "unpaid". Enum-valued
   columns must use exact membership instead. */

/** The row's value must exactly equal one of the selected option values. */
export function arrIncludesExact<TData>(
  row: Row<TData>,
  columnId: string,
  filterValue: unknown,
): boolean {
  const values = Array.isArray(filterValue) ? filterValue : [];
  if (values.length === 0) return true;
  return values.includes(row.getValue(columnId));
}

/**
 * The toolbar search over a row: the term (trimmed, any case) inside any
 * field, or inside any amount written as 0.00 so "12.5" finds 12.50. In
 * discreet mode amounts are left out: a search by amount would tell the
 * amounts the screen hides.
 */
export function matchesSearch(value: unknown, fields: unknown[], amounts: unknown[] = []): boolean {
  const term = searchKey(String(value ?? ""));
  if (!term) return true;
  const figures = isDiscreet()
    ? []
    : amounts
        .filter((amount) => amount !== null && amount !== undefined && amount !== "")
        .flatMap((amount) => {
          const numeric = Number(amount);
          return [numeric.toFixed(2), String(numeric)];
        });
  return [...fields, ...figures].some(
    (field) => field !== null && field !== undefined && searchKey(String(field)).includes(term),
  );
}

/** The search over a phone number, however it is spaced or prefixed. */
export function matchesPhone(value: unknown, phone: string | null | undefined): boolean {
  const token = normalizePhoneSearchToken(String(value ?? ""));
  return token !== "" && normalizePhoneSearchToken(phone).includes(token);
}
