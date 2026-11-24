import type { Column } from "@tanstack/react-table";
import type * as React from "react";

import {
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
} from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/* ── Column header, adapted ────────────────────────────────────────────
   Clicking a sortable header simply CYCLES the sort (asc → desc → off) —
   no dropdown, no hide entry; column customization lives behind the
   toolbar's Columns button. The label inherits the kit's header type
   (bold, sentence case, the table's largest body size) from the th. */

interface DataTableColumnHeaderProps<TData, TValue>
  extends React.ComponentProps<"button"> {
  column: Column<TData, TValue>;
  label: string;
}

export function DataTableColumnHeader<TData, TValue>({
  column,
  label,
  className,
  ...props
}: DataTableColumnHeaderProps<TData, TValue>) {
  if (!column.getCanSort()) {
    return <span className={cn(className)}>{label}</span>;
  }

  const sorted = column.getIsSorted();

  const cycleSorting = () => {
    if (sorted === "asc") column.toggleSorting(true);
    else if (sorted === "desc") column.clearSorting();
    else column.toggleSorting(false);
  };

  return (
    <button
      type="button"
      onClick={cycleSorting}
      aria-label={label}
      className={cn(
        // Inherits the th's bold sentence-case foreground type; the chevron
        // alone signals sort state (idle chevrons sit dimmed).
        "-ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors duration-fast hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {label}
      {sorted === "desc" ? (
        <ChevronDown />
      ) : sorted === "asc" ? (
        <ChevronUp />
      ) : (
        <ChevronsUpDown className="opacity-45" />
      )}
    </button>
  );
}
