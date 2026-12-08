import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * How many: beside a tab's label, a group's or a column's heading, a card's
 * title. A quiet figure with no chip. `unread`: something new waits (the
 * notification bell), a small pill on the accent.
 */
function Count({ unread = false, className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { unread?: boolean }) {
  return (
    <span
      className={cn(
        "tabular-nums",
        unread
          ? "flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-micro font-semibold leading-none text-primary-foreground"
          : "text-xs font-normal text-subtle",
        className,
      )}
      {...props}
    />
  );
}

export { Count };
