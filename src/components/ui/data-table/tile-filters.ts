import type { ColumnFiltersState } from "@tanstack/react-table";
import { useState } from "react";

/**
 * Column filters a metric tile (or a link from another page) opens a list
 * table with. A table exports its own as named presets beside its columns
 * (`satisfies Record<string, TileFilters>`), so a page names a preset, never a
 * column id; DataTable refuses an id it has no column for.
 */
export type TileFilters = readonly { readonly id: string; readonly value: unknown }[];

/**
 * A page's tile filters: `show(filters, tab)` switches to the tab (through
 * `setTab`) and asks its table for the filters; `requested(tab)` is the
 * table's `filterRequest`. Each `show` is a new request, so the same tile
 * clicked twice filters twice.
 */
export function useTileFilters<Tab extends string = never>(setTab?: (tab: Tab) => void) {
  const [request, setRequest] = useState<{ tab: Tab | undefined; filters: ColumnFiltersState }>();
  return {
    show: (filters: TileFilters = [], tab?: Tab) => {
      if (tab !== undefined) setTab?.(tab);
      setRequest({ tab, filters: [...filters] });
    },
    requested: (tab?: Tab): ColumnFiltersState | undefined => (request && request.tab === tab ? request.filters : undefined),
  };
}
