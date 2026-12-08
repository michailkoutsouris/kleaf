import type { Table } from "@tanstack/react-table";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CaretLeftIcon,
  CaretRightIcon,
  CaretDoubleLeftIcon,
  CaretDoubleRightIcon,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── DiceUI pagination, adapted ────────────────────────────────────────
   Left: the platform's "Showing X of Y" summary, always (it is how a
   search tells how many rows it kept). Right: rows-per-page, page
   indicator and the nav buttons, only while the list is longer than one
   page (`showsPagination`). */

/** Sentinel pageSize meaning "show every row on one page". */
export const PAGE_SIZE_ALL = 100000;

/** The rows-per-page every list table opens on (useDataTable), so long
 *  lists paginate instead of rendering in full; "All" stays one pick away
 *  in the rows-per-page menu. */
export const DEFAULT_TABLE_PAGE_SIZE = 20;

const PAGE_SIZE_OPTIONS = [10, 20, 30, 50];

/** Whether the pager has anything to do: the list is longer than one page
 *  at the current size, or at the default size (so a person who picked
 *  "All" can pick a page size again). */
function showsPagination<TData>(table: Table<TData>) {
  const { pageSize } = table.getState().pagination;
  return table.getCoreRowModel().rows.length > Math.min(pageSize, DEFAULT_TABLE_PAGE_SIZE);
}

interface DataTablePaginationProps<TData> extends React.ComponentProps<"div"> {
  table: Table<TData>;
  summaryLabel?: string;
}

export function DataTablePagination<TData>({
  table,
  summaryLabel,
  className,
  ...props
}: DataTablePaginationProps<TData>) {
  const filteredCount = table.getFilteredRowModel().rows.length;
  const totalCount = table.getCoreRowModel().rows.length;

  return (
    <div
      className={cn(
        "flex w-full items-center justify-between gap-6",
        className,
      )}
      {...props}
    >
      <div className="flex-1 whitespace-nowrap text-xs text-muted-foreground">
        {t("Showing")} {filteredCount} {t("of")} {totalCount}
        {summaryLabel ? ` ${summaryLabel}` : null}
      </div>
      {showsPagination(table) ? (
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-2">
            <p className="whitespace-nowrap text-xs text-muted-foreground">
              {t("Rows per page")}
            </p>
            <Select
              value={`${table.getState().pagination.pageSize}`}
              onValueChange={(value) => table.setPageSize(Number(value))}
            >
              <SelectTrigger
                className="h-8 w-[5.5rem]"
                aria-label={t("Rows per page")}
              >
                <SelectValue>
                  {table.getState().pagination.pageSize >= PAGE_SIZE_ALL
                    ? t("All")
                    : table.getState().pagination.pageSize}
                </SelectValue>
              </SelectTrigger>
              <SelectContent side="top">
                <SelectItem value={`${PAGE_SIZE_ALL}`}>{t("All")}</SelectItem>
                {PAGE_SIZE_OPTIONS.map((pageSize) => (
                  <SelectItem key={pageSize} value={`${pageSize}`}>
                    {pageSize}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="whitespace-nowrap text-xs text-muted-foreground">
            {t("Page")} {table.getState().pagination.pageIndex + 1} {t("of")}{" "}
            {Math.max(1, table.getPageCount())}
          </div>
          <div className="flex items-center gap-1">
            <Button
              aria-label={t("First page")}
              variant="outline"
              size="icon-sm"
              onClick={() => table.setPageIndex(0)}
              disabled={!table.getCanPreviousPage()}
            >
              <CaretDoubleLeftIcon />
            </Button>
            <Button
              aria-label={t("Previous page")}
              variant="outline"
              size="icon-sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <CaretLeftIcon />
            </Button>
            <Button
              aria-label={t("Next page")}
              variant="outline"
              size="icon-sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              <CaretRightIcon />
            </Button>
            <Button
              aria-label={t("Last page")}
              variant="outline"
              size="icon-sm"
              onClick={() =>
                table.setPageIndex(Math.max(0, table.getPageCount() - 1))
              }
              disabled={!table.getCanNextPage()}
            >
              <CaretDoubleRightIcon />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
