import * as React from "react";

import { cn } from "@/lib/utils";

/** A row's name and its secondary text on the one line a list row has (the name first, then a code or a detail). */
const DataTableTextStack = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span ref={ref} className={cn("flex min-w-0 items-baseline gap-2", className)} {...props} />
));
DataTableTextStack.displayName = "DataTableTextStack";

const DataTablePrimaryText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      "block truncate text-control font-medium leading-5 text-foreground",
      className,
    )}
    {...props}
  />
));
DataTablePrimaryText.displayName = "DataTablePrimaryText";

const DataTableSecondaryText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      "block truncate text-xs leading-4 text-muted-foreground",
      className,
    )}
    {...props}
  />
));
DataTableSecondaryText.displayName = "DataTableSecondaryText";

const DataTableCodeText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      "whitespace-nowrap font-mono text-figure tracking-normal text-muted-foreground tabular-nums",
      className,
    )}
    {...props}
  />
));
DataTableCodeText.displayName = "DataTableCodeText";

const DataTableDateText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      "whitespace-nowrap text-control text-muted-foreground tabular-nums",
      className,
    )}
    {...props}
  />
));
DataTableDateText.displayName = "DataTableDateText";

const DataTableNumericText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      "font-mono text-figure tracking-normal text-foreground tabular-nums",
      className,
    )}
    {...props}
  />
));
DataTableNumericText.displayName = "DataTableNumericText";

const DataTableAmountText = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    data-amount=""
    className={cn(
      "font-mono text-figure font-medium tracking-normal text-foreground tabular-nums",
      className,
    )}
    {...props}
  />
));
DataTableAmountText.displayName = "DataTableAmountText";

/** An empty cell: the one glyph (an em dash) unless a word says more ("Never counted"). */
const DataTablePlaceholder = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, children = "—", ...props }, ref) => (
  <span
    ref={ref}
    className={cn("text-control text-muted-foreground/70", className)}
    {...props}
  >
    {children}
  </span>
));
DataTablePlaceholder.displayName = "DataTablePlaceholder";

export {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
};
