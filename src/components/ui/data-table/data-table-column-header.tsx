import type { Column } from "@tanstack/react-table";
import type * as React from "react";

import { CaretDownIcon, CaretUpDownIcon, CaretUpIcon } from "@/components/ui/phosphor-icons";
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
        "inline-flex items-center gap-1 rounded-sm px-1.5 py-1 transition-colors duration-fast ease-kleaf hover:bg-fill-hover hover:text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0",
        // The label lines up with the column's text: the padding hangs out on the far side.
        column.columnDef.meta?.align === "right" ? "-mr-1.5" : "-ml-1.5",
        sorted && "text-foreground",
        className,
      )}
      {...props}
    >
      {label}
      {sorted === "desc" ? (
        <CaretDownIcon />
      ) : sorted === "asc" ? (
        <CaretUpIcon />
      ) : (
        <CaretUpDownIcon className="opacity-45" />
      )}
    </button>
  );
}
