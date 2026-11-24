import type { ReactNode } from "react";

import { DataToolbar } from "@/components/ui/data-toolbar";
import { cn } from "@/lib/utils";

/* ── Legacy list-table shell ───────────────────────────────────────────
   Toolbar + content wrapper for tables built before the data-table kit.
   The main app no longer uses it — every list table under src/ renders
   `ui/data-table/` (DataTable + DataTableToolbar), which owns its own
   search/filter/column controls. This survives for the admin console
   (console/pages/*), which still composes its tables by hand.

   Do NOT reach for this in new app code. The table state surfaces it
   used to export live in `ui/data-table-state.tsx`. */

interface DataTableShellProps {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  summary?: ReactNode;
  emptyState?: ReactNode;
  showZeroState?: boolean;
  hideToolbarWhenZeroState?: boolean;
  className?: string;
  toolbarClassName?: string;
  wrapContent?: boolean;
  children: ReactNode;
}

const DataTableShell = ({
  search,
  filters,
  actions,
  summary,
  emptyState,
  showZeroState = false,
  hideToolbarWhenZeroState = false,
  className,
  toolbarClassName,
  wrapContent = false,
  children,
}: DataTableShellProps) => {
  const shouldShowZeroState = showZeroState && Boolean(emptyState);
  const shouldShowToolbar = !shouldShowZeroState || !hideToolbarWhenZeroState;

  const desktopContent = wrapContent ? (
    <div className="rounded-lg border bg-card">{children}</div>
  ) : (
    children
  );

  return (
    <div className={cn("space-y-4", className)}>
      {shouldShowToolbar ? (
        <DataToolbar
          search={search}
          filters={filters}
          actions={actions}
          summary={summary}
          controlsClassName={toolbarClassName}
        />
      ) : null}

      {shouldShowZeroState ? emptyState : desktopContent}
    </div>
  );
};

export { DataTableShell };
