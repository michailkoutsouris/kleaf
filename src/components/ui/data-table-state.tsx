import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/state";
import { TableCell, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* ── List-table state surfaces ─────────────────────────────────────────
   Three shapes, and the distinction matters:

   • DataTableZeroState replaces the WHOLE table when the dataset itself
     is empty ("no locations yet") — there are no columns worth showing.
   • DataTableStateRow renders INSIDE a table body, spanning the columns,
     for loading/empty/error states where the header still belongs.
   • DataTableEmptyStateRow is the richer in-body variant (icon, title,
     description, action) — used by the admin console's hand-built
     tables.

   For tables on the `ui/data-table/` kit, the filtered-empty case ("no
   results for these filters") is owned by DataTable's own
   `emptyContent`, not by these. */

type DataTableState = "loading" | "empty" | "error";

interface DataTableStateRowProps {
  state: DataTableState;
  colSpan: number;
  message?: ReactNode;
  className?: string;
  children?: ReactNode;
}

interface DataTableEmptyStateRowProps {
  colSpan: number;
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  surfaceClassName?: string;
}

interface DataTableZeroStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  contentClassName?: string;
  surfaceClassName?: string;
}

const DEFAULT_STATE_MESSAGES: Record<DataTableState, string> = {
  loading: "Loading...",
  empty: "No results found.",
  error: "Unable to load data. Please try again.",
};

const DataTableStateRow = ({
  state,
  colSpan,
  message,
  className,
  children,
}: DataTableStateRowProps) => {
  return (
    <TableRow>
      <TableCell
        colSpan={colSpan}
        className={cn(
          "select-none py-8 text-center text-sm",
          state === "error" ? "text-destructive" : "text-muted-foreground",
          className,
        )}
      >
        {children || message || t(DEFAULT_STATE_MESSAGES[state])}
      </TableCell>
    </TableRow>
  );
};

const DataTableEmptyStateRow = ({
  colSpan,
  icon,
  title,
  description,
  action,
  className,
  surfaceClassName,
}: DataTableEmptyStateRowProps) => {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className={cn("select-none p-0", className)}>
        <EmptyState
          density="compact"
          className={cn(
            "rounded-none border-0 bg-transparent py-8",
            surfaceClassName,
          )}
          icon={icon}
          title={title}
          description={description}
          action={action}
        />
      </TableCell>
    </TableRow>
  );
};

const DataTableZeroState = ({
  icon,
  title,
  description,
  action,
  className,
  contentClassName,
  surfaceClassName,
}: DataTableZeroStateProps) => {
  return (
    <Card className={cn("bg-card", className)}>
      <CardContent className={cn("py-10", contentClassName)}>
        <EmptyState
          icon={icon}
          title={title}
          description={description}
          action={action}
          className={surfaceClassName}
        />
      </CardContent>
    </Card>
  );
};

export { DataTableEmptyStateRow, DataTableStateRow, DataTableZeroState };
