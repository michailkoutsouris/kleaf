import type { Column, Row, Table } from "@tanstack/react-table";
import { useState } from "react";

import { downloadCsv, type CsvCell } from "@/lib/csv-export";

import "./types";

/* ── A list's CSV is the table itself ─────────────────────────────────
   Every list export writes what the table shows: its visible columns
   (the header's text, never the actions or the expand button), the rows
   left after the filters, in the current sort, every page. A column's
   value is its `meta.exportValue`, else its accessor's value: an option's
   label for a coded value, an amount as 0.00 (`meta.money`). */

/** The text a column's header shows (`meta.headerLabel`, else `meta.label`, else a plain string header). */
export function columnHeaderText<TData>(column: Column<TData, unknown>): string {
  const { header, meta } = column.columnDef;
  return meta?.headerLabel ?? meta?.label ?? (typeof header === "string" ? header : column.id);
}

function exportedColumn<TData>(column: Column<TData, unknown>): boolean {
  return column.id !== "actions" && Boolean(column.accessorFn || column.columnDef.meta?.exportValue);
}

function cellValue<TData>(column: Column<TData, unknown>, row: Row<TData>): CsvCell {
  const meta = column.columnDef.meta;
  if (meta?.exportValue) return meta.exportValue(row.original);
  const value = row.getValue<unknown>(column.id);
  const option = meta?.options?.find((candidate) => candidate.value === value);
  if (option) return option.label;
  if (typeof value === "number") return meta?.money ? value.toFixed(2) : value;
  return typeof value === "string" ? value : "";
}

/** `include` drops rows that are on screen but are not records (a suggestion, a draft). */
export function tableCsv<TData>(
  table: Table<TData>,
  include?: (row: TData) => boolean,
): { headers: string[]; rows: CsvCell[][] } {
  const columns = table.getVisibleLeafColumns().filter(exportedColumn);
  // The sorted model is the filtered rows in their current order, before paging.
  const rows = table.getSortedRowModel().rows.filter((row) => !include || include(row.original));
  return {
    headers: columns.map(columnHeaderText),
    rows: rows.map((row) => columns.map((column) => cellValue(column, row))),
  };
}

export function downloadTableCsv<TData>(
  table: Table<TData>,
  filename: string,
  include?: (row: TData) => boolean,
): void {
  const { headers, rows } = tableCsv(table, include);
  downloadCsv(filename, headers, rows);
}

/**
 * A page's export of a table it does not build: pass `ref` to the table's
 * DataTable `instanceRef`; `ready` is false while the table is not on screen
 * (another tab, the zero state). `include` as in `tableCsv`.
 */
export function useTableCsv<TData>(include?: (row: TData) => boolean) {
  const [table, setTable] = useState<Table<TData> | null>(null);
  return {
    ref: setTable,
    ready: table !== null,
    download: (filename: string) => {
      if (table) downloadTableCsv(table, filename, include);
    },
  };
}
