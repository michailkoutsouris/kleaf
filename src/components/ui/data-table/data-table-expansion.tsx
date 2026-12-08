import * as React from "react";

import { Button } from "@/components/ui/button";
import { CaretRightIcon } from "@/components/ui/phosphor-icons";
import { Table, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/formats";
import { cn } from "@/lib/utils";

import {
  DATA_TABLE_GRID_CLASS,
  DATA_TABLE_HEAD_CELL_CLASS,
} from "./data-table-styles";

interface DataTableExpandButtonProps extends Omit<
  React.ComponentProps<typeof Button>,
  "children" | "size"
> {
  expanded: boolean;
  showLabel: string;
  hideLabel: string;
}

const DataTableExpandButton = ({
  expanded,
  showLabel,
  hideLabel,
  className,
  onClick,
  ...props
}: DataTableExpandButtonProps) => {
  const label = expanded ? hideLabel : showLabel;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={cn("h-7 w-7", className)}
      aria-expanded={expanded}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.(event);
      }}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "transition-transform duration-fast ease-kleaf motion-reduce:transition-none",
          expanded ? "rotate-90" : undefined,
        )}
      >
        <CaretRightIcon />
      </span>
    </Button>
  );
};

// Omit "title": this panel takes a ReactNode heading, which is incompatible
// with the DOM's title?: string. It is destructured as content and never
// spread onto the div, so dropping the DOM attribute is the accurate type.
interface DataTableExpandedPanelProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title: React.ReactNode;
  count?: number;
}

const DataTableExpandedPanel = ({
  title,
  count,
  children,
  className,
  ...props
}: DataTableExpandedPanelProps) => (
  <div
    className={cn("space-y-2.5 bg-fill-sunken px-4 py-3 sm:px-5", className)}
    {...props}
  >
    {/* Inset by the frame's corner, like every label above a rounded box. */}
    <div className="flex items-center gap-2 px-[var(--radius-lg)]">
      <p className="text-xs font-semibold text-foreground">{title}</p>
      {count === undefined ? null : (
        <span className="font-mono text-[0.7rem] text-muted-foreground">
          {formatNumber(count)}
        </span>
      )}
    </div>
    <div className="kleaf-dt-frame overflow-hidden rounded-lg border border-border">
      {children}
    </div>
  </div>
);

const DataTableExpandedTable = React.forwardRef<
  HTMLTableElement,
  React.ComponentProps<typeof Table>
>(({ className, wrapperClassName, ...props }, ref) => (
  <Table
    ref={ref}
    wrapperClassName={cn("overflow-y-hidden", wrapperClassName)}
    className={cn(DATA_TABLE_GRID_CLASS, className)}
    {...props}
  />
));
DataTableExpandedTable.displayName = "DataTableExpandedTable";

const DataTableExpandedTableHeader = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <TableHeader className="[&_tr]:!border-b-0">
    <TableRow className="!border-b-0 hover:!bg-transparent">
      {children}
    </TableRow>
  </TableHeader>
);

const DataTableExpandedTableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ComponentProps<typeof TableHead>
>(({ className, ...props }, ref) => (
  <TableHead
    ref={ref}
    className={cn(DATA_TABLE_HEAD_CELL_CLASS, className)}
    {...props}
  />
));
DataTableExpandedTableHead.displayName = "DataTableExpandedTableHead";

export {
  DataTableExpandButton,
  DataTableExpandedPanel,
  DataTableExpandedTable,
  DataTableExpandedTableHead,
  DataTableExpandedTableHeader,
};
