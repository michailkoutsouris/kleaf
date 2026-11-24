import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface DataToolbarProps {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  summary?: ReactNode;
  className?: string;
  controlsClassName?: string;
}

const DataToolbar = ({
  search,
  filters,
  actions,
  summary,
  className,
  controlsClassName,
}: DataToolbarProps) => {
  const hasControls = Boolean(search || filters || actions);
  const hasSummary = Boolean(summary);

  if (!hasControls && !hasSummary) {
    return null;
  }

  return (
    <div className={cn("space-y-3", className)}>
      {hasControls ? (
        <div
          className={cn(
            "flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between",
            controlsClassName
          )}
        >
          {search || filters ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 lg:items-center">
              {search ? <div className="min-w-0 flex-1">{search}</div> : null}
              {filters ? (
                <div className="flex shrink-0 items-center gap-2">{filters}</div>
              ) : null}
            </div>
          ) : null}
          {actions ? (
            <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}

      {summary ? <div className="text-sm text-muted-foreground">{summary}</div> : null}
    </div>
  );
};

export { DataToolbar };
