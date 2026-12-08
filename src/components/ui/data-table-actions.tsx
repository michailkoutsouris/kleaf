import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { Button, type ButtonProps } from "@/components/ui/button";
import type { Tone } from "@/components/ui/tone";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface DataTableIconActionButtonProps
  extends Omit<ButtonProps, "size" | "variant"> {
  /** Row actions rest quiet so a table of them does not shout; only a removing action turns red under the pointer. */
  tone?: Extract<Tone, "neutral" | "danger">;
}

const DataTableIconActionButton = React.forwardRef<
  HTMLButtonElement,
  DataTableIconActionButtonProps
>(({ tone = "neutral", ...props }, ref) => (
  <Button ref={ref} variant={tone === "danger" ? "quiet-danger" : "quiet"} size="icon-sm" {...props} />
));
DataTableIconActionButton.displayName = "DataTableIconActionButton";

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
 * most buttons a row shows (`buttons`, three at most).
 */
function rowActionsColumn<TData>(
  cell: (row: TData) => React.ReactNode,
  { buttons = 2 }: { buttons?: 1 | 2 | 3 } = {},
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

export { DataTableIconActionButton, DataTableRowActions, rowActionsColumn };
