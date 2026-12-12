import type { VisibilityState } from "@tanstack/react-table";

/**
 * How a list table opens as a related list: on a record's own page or in its
 * history dialog, the columns that name that record (`recordColumns`) and the
 * toolbar go, since the page is that record. `hidden` are the columns the
 * table hides anyway.
 */
export function relatedListPreset(related: boolean, recordColumns: readonly string[], hidden: VisibilityState = {}) {
  return {
    columnVisibility: related ? { ...hidden, ...Object.fromEntries(recordColumns.map((id) => [id, false])) } : hidden,
    toolbar: !related,
  };
}
