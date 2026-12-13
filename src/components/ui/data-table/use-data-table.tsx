import {
  getCoreRowModel,
  getExpandedRowModel,
  getFacetedMinMaxValues,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type TableOptions,
} from "@tanstack/react-table";
import * as React from "react";

import { DataTableColumnHeader } from "./data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "./data-table-pagination";
import { matchesPhone, matchesSearch } from "./filters";
import "./types";

/* Every list table is built here, so the conventions live in one place:
   every row model the toolbar can ask for (faceted values and min/max
   for range filters, expansion), 20 rows a page, the "actions" column
   pinned right, a sortable header from `meta.label`, and the search
   column's filter from `meta.search`. A table passes its data, columns
   and what differs (getRowId, initial sorting, hidden columns). */

export type DataTableOptions<TData> = Omit<
  TableOptions<TData>,
  | "getCoreRowModel"
  | "getSortedRowModel"
  | "getFilteredRowModel"
  | "getFacetedRowModel"
  | "getFacetedUniqueValues"
  | "getFacetedMinMaxValues"
  | "getPaginationRowModel"
  | "getExpandedRowModel"
>;

function withDefaults<TData>(column: ColumnDef<TData>): ColumnDef<TData> {
  const meta = column.meta;
  const resolved = { ...column };
  // Only set what is missing: an explicit undefined would replace TanStack's own defaults.
  if (resolved.header === undefined && meta?.label) {
    const label = meta.headerLabel ?? meta.label;
    resolved.header = ({ column: target }) => <DataTableColumnHeader column={target} label={label} />;
  }
  if (resolved.filterFn === undefined && meta?.search) {
    const { search, searchAmounts, searchPhones } = meta;
    resolved.filterFn = (row, _columnId, value) =>
      matchesSearch(value, search(row.original), searchAmounts?.(row.original)) ||
      (searchPhones?.(row.original) ?? []).some((phone) => matchesPhone(value, phone));
  }
  return resolved;
}

export function useDataTable<TData>({ columns, initialState, ...options }: DataTableOptions<TData>) {
  const resolvedColumns = React.useMemo(() => columns.map(withDefaults), [columns]);
  return useReactTable({
    ...options,
    columns: resolvedColumns,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Row actions stay in view while the table scrolls sideways.
      columnPinning: { right: ["actions"] },
      ...initialState,
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getFacetedMinMaxValues: getFacetedMinMaxValues(),
    getPaginationRowModel: getPaginationRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  });
}
