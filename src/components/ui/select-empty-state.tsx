import * as React from "react";

import { cn } from "@/lib/utils";

interface SelectEmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** Optional hint under the title (e.g. how to create the first entry). */
  description?: React.ReactNode;
  className?: string;
}

/**
 * Empty state rendered INSIDE a dropdown (`SelectContent`, popover list, …)
 * when there are no options yet. Keeps dropdowns from opening onto a blank
 * panel — same tone as the table/page `EmptyState`, sized for a popover.
 */
export function SelectEmptyState({
  icon,
  title,
  description,
  className,
}: SelectEmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1.5 px-4 py-6 text-center",
        className,
      )}
    >
      {icon ? (
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary/60 text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
      ) : null}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}
