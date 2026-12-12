import type { Column, Row, Table } from "@tanstack/react-table";
import { useState } from "react";

import { useBusiness } from "@/context/BusinessContext";
import { downloadCsv, type CsvCell } from "@/lib/csv-export";
import { fileName } from "@/lib/download";
import { businessToday, csvAmount } from "@/lib/formats";

import "./types";

/* ── A list's CSV is the table itself ─────────────────────────────────
   Every list export writes what the table shows: its visible columns
   (the header's text, never the actions or the expand button), the rows
   left after the filters, in the current sort, every page. A column's
   value is its `meta.exportValue`, else its accessor's value: an option's
   label for a coded value, an amount in its currency's decimals
   (`meta.money`, the business currency). */

/** The text a column's header shows (`meta.headerLabel`, else `meta.label`, else a plain string header). */
function columnHeaderText<TData>(column: Column<TData, unknown>): string {
  const { header, meta } = column.columnDef;
  return meta?.headerLabel ?? meta?.label ?? (typeof header === "string" ? header : column.id);
}

function exportedColumn<TData>(column: Column<TData, unknown>): boolean {
  return column.id !== "actions" && Boolean(column.accessorFn || column.columnDef.meta?.exportValue);
}

function cellValue<TData>(column: Column<TData, unknown>, row: Row<TData>, currencyCode: string | null): CsvCell {
  const meta = column.columnDef.meta;
  if (meta?.exportValue) return meta.exportValue(row.original);
  const value = row.getValue<unknown>(column.id);
  const option = meta?.options?.find((candidate) => candidate.value === value);
  if (option) return option.label;
  if (typeof value === "number") return meta?.money ? csvAmount(value, currencyCode) : value;
  return typeof value === "string" ? value : "";
}

/** `include` drops rows that are on screen but are not records (a suggestion, a draft). `currencyCode` is the business currency. */
export function tableCsv<TData>(
  table: Table<TData>,
  include?: (row: TData) => boolean,
  currencyCode: string | null = null,
): { headers: string[]; rows: CsvCell[][] } {
  const columns = table.getVisibleLeafColumns().filter(exportedColumn);
  // The sorted model is the filtered rows in their current order, before paging.
  const rows = table.getSortedRowModel().rows.filter((row) => !include || include(row.original));
  return {
    headers: columns.map(columnHeaderText),
    rows: rows.map((row) => columns.map((column) => cellValue(column, row, currencyCode))),
  };
}

function downloadTableCsv<TData>(
  table: Table<TData>,
  filename: string,
  include?: (row: TData) => boolean,
  currencyCode: string | null = null,
): void {
  const { headers, rows } = tableCsv(table, include, currencyCode);
  downloadCsv(filename, headers, rows);
}

/**
 * A page's export of a table it does not build: pass `ref` to the table's
 * DataTable `instanceRef` and `csv` to ExportCsvButton. `ready` is false while
 * the table is not on screen (another tab, the zero state). The file is
 * kleaf-<name>-<business date>.csv. `include` as in `tableCsv`.
 */
export function useTableCsv<TData>(name: string, include?: (row: TData) => boolean): TableCsv<TData> {
  const [table, setTable] = useState<Table<TData> | null>(null);
  const { currencyCode, timeZone } = useBusiness();
  return {
    ref: setTable,
    ready: table !== null,
    download: () => {
      if (table) downloadTableCsv(table, fileName(`kleaf-${name}-${businessToday(timeZone)}`, "csv"), include, currencyCode);
    },
  };
}

export type TableCsv<TData = unknown> = {
  ref: (table: Table<TData> | null) => void;
  ready: boolean;
  download: () => void;
};
