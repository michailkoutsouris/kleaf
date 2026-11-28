import * as React from "react";

import { cn } from "@/lib/utils";

/* The lines of a document being edited in a dialog (a sale, a quote): one
   bordered list with a hairline between lines, and the totals under it at the
   trailing edge. A line is a grid of Fields; what is rarely changed on a line
   goes in a CollapsibleRegion inside it. */

const LineItemList = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      role="list"
      className={cn("divide-y divide-border rounded-lg border border-border", className)}
      {...props}
    />
  ),
);
LineItemList.displayName = "LineItemList";

const LineItemRow = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} role="listitem" className={cn("grid gap-3 p-3", className)} {...props} />
  ),
);
LineItemRow.displayName = "LineItemRow";

/** A read-only figure in a line (its total), set like a control so it lines up with the inputs beside it. */
const LineItemFigure = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex h-[var(--control-h)] items-center justify-end font-mono text-[0.8125rem] font-medium tabular-nums",
      className,
    )}
    {...props}
  />
);

/** The totals under the lines: `LineItemTotalRow`s, the last one `total`. */
const LineItemTotals = ({ className, ...props }: React.HTMLAttributes<HTMLDListElement>) => (
  <dl className={cn("ml-auto grid w-full max-w-xs gap-1.5 text-[0.8125rem]", className)} {...props} />
);

const LineItemTotalRow = ({
  label,
  value,
  total = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  /** The figure the document comes to: heavier, over a hairline. */
  total?: boolean;
}) => (
  <div
    className={cn(
      "flex items-baseline justify-between gap-4",
      total && "mt-1 border-t border-border pt-2 text-sm font-semibold",
    )}
  >
    <dt className={total ? undefined : "text-muted-foreground"}>{label}</dt>
    <dd className="font-mono tabular-nums">{value}</dd>
  </div>
);

export { LineItemFigure, LineItemList, LineItemRow, LineItemTotalRow, LineItemTotals };
