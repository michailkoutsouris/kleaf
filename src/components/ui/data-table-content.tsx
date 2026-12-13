import * as React from "react";

import { cn } from "@/lib/utils";
import { emailAddress } from "@/shared/mailto";
import { formatPhoneDisplayValue } from "@/shared/phone";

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

/**
 * A contact's email or phone in a table: a mailto: or tel: link the mail or
 * phone app opens (a row's click leaves a link alone), the phone shown spaced;
 * the placeholder when there is none. Text that is no address stays text.
 */
function DataTableContactLink({ kind, value }: { kind: "email" | "phone"; value: string | null | undefined }) {
  if (!value) return <DataTablePlaceholder />;
  const text = kind === "phone" ? formatPhoneDisplayValue(value) || value : value;
  const target = kind === "phone" ? value.replace(/[^\d+]/g, "") : emailAddress(value);
  if (!target) return <>{text}</>;
  return (
    <a
      href={`${kind === "phone" ? "tel" : "mailto"}:${target}`}
      className={cn("hover:text-accent-text hover:underline", kind === "phone" && "whitespace-nowrap")}
    >
      {text}
    </a>
  );
}

export {
  DataTableAmountText,
  DataTableContactLink,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
};
