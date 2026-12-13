import type { Column, Row, Table } from "@tanstack/react-table";
import { downloadCsv, type CsvCell } from "@/lib/csv-export";
import { fileName } from "@/shared/file-name";
import { businessToday, csvAmount } from "@/lib/formats";

import "./types";

/* ── A list's CSV is the table itself ─────────────────────────────────
   Every list export writes what the table shows: its visible columns
   (the header's text, never the actions or the expand button), the rows
   left after the filters, in the current sort, every page. A column's
   value is its `meta.exportValue`, else its accessor's value: an option's
   label for a coded value, an amount in its currency's decimals
   (`meta.money`, the row's currency or the business currency). */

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
  if (typeof value === "number") {
    if (!meta?.money) return value;
    const rowCurrency = (row.original as { currency?: string | null } | null | undefined)?.currency;
    return csvAmount(value, rowCurrency || currencyCode);
  }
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

/** Saves the table as kleaf-<name>-<business date>.csv. */
export function downloadTableCsv<TData>(
  table: Table<TData>,
  name: string,
  { include, currencyCode = null, timeZone }: { include?: (row: TData) => boolean; currencyCode?: string | null; timeZone: string },
): void {
  const { headers, rows } = tableCsv(table, include, currencyCode);
  downloadCsv(fileName(`kleaf-${name}-${businessToday(timeZone)}`, "csv"), headers, rows);
}
