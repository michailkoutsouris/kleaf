import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/**
 * A list of rows divided by hairlines. In a dialog it is a bordered box
 * (`.kleaf-inset-list`); `bare` drops the box for a list that already sits in
 * a panel or card, which is its frame.
 */
function InsetList({ bare = false, className, ...props }: React.ComponentProps<"ul"> & { bare?: boolean }) {
  return (
    <ul
      data-slot="inset-list"
      className={cn(bare ? "divide-y divide-border" : "kleaf-inset-list overflow-hidden", className)}
      {...props}
    />
  );
}

/**
 * One row of an InsetList: an optional leading mark (a colour dot), the
 * title with a line under it, then what sits at the trailing edge (figures,
 * icon buttons).
 */
function ListRow({
  leading,
  title,
  description,
  trailing,
  className,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <li data-slot="list-row" className={cn("flex min-h-[var(--control-h)] items-center gap-3 py-1 pl-3 pr-1 text-control", className)}>
      {leading}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        {description ? <p className="truncate text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {trailing}
    </li>
  );
}

/**
 * A checkbox and its text, the whole label clicks it. `row` makes it a full
 * row of an InsetList, with the hover wash; `leading` (a colour dot) sits
 * before the text, `trailing` (a count) at its end.
 */
function CheckboxRow({
  checked,
  onCheckedChange,
  disabled,
  row = false,
  leading,
  trailing,
  className,
  children,
}: {
  leading?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  row?: boolean;
  trailing?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const label = (
    <label
      data-slot="checkbox-row"
      className={cn(
        "flex min-w-0 cursor-pointer items-center gap-2 text-control",
        row && "min-h-[var(--control-h)] gap-3 px-3 py-1.5 hover:bg-fill-hover",
        className,
      )}
    >
      <Checkbox checked={checked} onCheckedChange={(next) => onCheckedChange(next === true)} disabled={disabled} />
      {leading}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </label>
  );
  return row ? <li>{label}</li> : label;
}

/** The ids with `id` added (on) or taken out (off), each once. */
function toggleId<T>(ids: readonly T[], id: T, on: boolean): T[] {
  return on ? [...new Set([...ids, id])] : ids.filter((item) => item !== id);
}

export { CheckboxRow, InsetList, ListRow, toggleId };
