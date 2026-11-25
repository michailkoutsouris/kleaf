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
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── DiceUI pagination, adapted ────────────────────────────────────────
   Left: the platform's "Showing X of Y" summary (or the selected count
   while rows are selected). Right: rows-per-page, page indicator and the
   nav buttons. */

/** Sentinel pageSize meaning "show every row on one page". */
export const PAGE_SIZE_ALL = 100000;

/** The default rows-per-page a list table opens on (the second-lowest of
 *  the size options) so long lists paginate instead of rendering in full;
 *  "All" stays one pick away in the rows-per-page menu. */
export const DEFAULT_TABLE_PAGE_SIZE = 20;

interface DataTablePaginationProps<TData> extends React.ComponentProps<"div"> {
  table: Table<TData>;
  pageSizeOptions?: number[];
  summaryLabel?: string;
}

export function DataTablePagination<TData>({
  table,
  pageSizeOptions = [10, 20, 30, 50],
  summaryLabel,
  className,
  ...props
}: DataTablePaginationProps<TData>) {
  const selectedCount = table.getFilteredSelectedRowModel().rows.length;
  const filteredCount = table.getFilteredRowModel().rows.length;
  const totalCount = table.getCoreRowModel().rows.length;

  return (
    <div
      className={cn(
        "flex w-full flex-col-reverse items-center justify-between gap-3 sm:flex-row sm:gap-6",
        className,
      )}
      {...props}
    >
      <div className="flex-1 whitespace-nowrap text-xs text-muted-foreground">
        {selectedCount > 0 ? (
          <>
            {selectedCount} / {filteredCount} {t("selected")}
          </>
        ) : (
          <>
            {t("Showing")} {filteredCount} {t("of")} {totalCount}
            {summaryLabel ? ` ${summaryLabel}` : null}
          </>
        )}
      </div>
      <div className="flex flex-col-reverse items-center gap-3 sm:flex-row sm:gap-5">
        <div className="flex items-center gap-2">
          <p className="whitespace-nowrap text-xs text-muted-foreground">
            {t("Rows per page")}
          </p>
          <Select
            value={`${table.getState().pagination.pageSize}`}
            onValueChange={(value) => table.setPageSize(Number(value))}
          >
            <SelectTrigger className="h-8 w-[5.5rem]" aria-label={t("Rows per page")}>
              <SelectValue>
                {table.getState().pagination.pageSize >= PAGE_SIZE_ALL
                  ? t("All")
                  : table.getState().pagination.pageSize}
              </SelectValue>
            </SelectTrigger>
            <SelectContent side="top">
              <SelectItem value={`${PAGE_SIZE_ALL}`}>{t("All")}</SelectItem>
              {pageSizeOptions.map((pageSize) => (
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
            className="hidden lg:inline-flex"
            onClick={() => table.setPageIndex(0)}
            disabled={!table.getCanPreviousPage()}
          >
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button
            aria-label={t("Previous page")}
            variant="outline"
            size="icon-sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            aria-label={t("Next page")}
            variant="outline"
            size="icon-sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            aria-label={t("Last page")}
            variant="outline"
            size="icon-sm"
            className="hidden lg:inline-flex"
            onClick={() => table.setPageIndex(Math.max(0, table.getPageCount() - 1))}
            disabled={!table.getCanNextPage()}
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
