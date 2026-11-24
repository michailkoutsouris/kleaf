import type { Row } from "@tanstack/react-table";

/* ── Faceted filter functions ─────────────────────────────────────────
   TanStack's built-in "arrIncludesSome" calls `.includes()` on the cell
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
