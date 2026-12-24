import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { Checkbox } from "@/components/ui/checkbox";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * A row's action buttons, at the cell's trailing edge, close enough that
 * three fit a 120px column. A click anywhere in it is the buttons', never
 * the row's (DataTable skips `data-row-click-ignore`).
 */
const DataTableRowActions = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-row-click-ignore=""
    className={cn("flex items-center justify-end gap-0.5", className)}
    {...props}
  />
));
DataTableRowActions.displayName = "DataTableRowActions";

/**
 * The "actions" column every list table ends with: a header only screen
 * readers hear, pinned right by useDataTable, and wide enough for the
 * most buttons a row shows (`buttons`, five at most).
 */
function rowActionsColumn<TData>(
  cell: (row: TData) => React.ReactNode,
  { buttons = 2 }: { buttons?: 1 | 2 | 3 | 4 | 5 } = {},
): ColumnDef<TData> {
  return {
    id: "actions",
    header: () => <span className="sr-only">{t("Actions")}</span>,
    cell: ({ row }) => <DataTableRowActions>{cell(row.original)}</DataTableRowActions>,
    enableSorting: false,
    enableHiding: false,
    // An icon button is 32px, plus the cell's padding.
    size: 24 + 32 * buttons,
  };
}

/**
 * The column of ticks a list with a bulk change starts with. The head's box
 * takes every row the filters leave, on every page. Rows ticked and then hidden
 * by a filter stay ticked but count for nothing: read `getFilteredSelectedRowModel`.
 */
function selectColumn<TData>(name: (row: TData) => string): ColumnDef<TData> {
  return {
    id: "select",
    header: ({ table }) => {
      const picked = table.getFilteredSelectedRowModel().rows.length;
      const all = table.getFilteredRowModel().rows.length;
      return (
        <Checkbox
          aria-label={t("Select all")}
          data-select-all=""
          checked={picked === 0 ? false : picked === all || "indeterminate"}
          onCheckedChange={(on) => table.toggleAllRowsSelected(on === true)}
        />
      );
    },
    cell: ({ row }) => (
      <Checkbox
        aria-label={t("Select {{name}}", { name: name(row.original) })}
        checked={row.getIsSelected()}
        onCheckedChange={(on) => row.toggleSelected(on === true)}
      />
    ),
    enableSorting: false,
    enableHiding: false,
    size: 40,
  };
}

export { DataTableRowActions, rowActionsColumn, selectColumn };
