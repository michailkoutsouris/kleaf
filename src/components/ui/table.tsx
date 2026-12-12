import * as React from "react";

import { cn } from "@/lib/utils";

interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  /** Classes for the wrapper <div>, the table's horizontal scroller. */
  wrapperClassName?: string;
  /** The scroller's ref and attributes, for a table that reads its scroll (DataTable's pinned column). */
  wrapperProps?: React.ComponentPropsWithRef<"div"> & Record<`data-${string}`, string | boolean | undefined>;
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, wrapperClassName, wrapperProps, ...props }, ref) => (
    // Ledger-sheet look: the table sits OPEN on its page — no card box, no
    // border, no fill. Eyebrow-caps headers over one strong rule (TableHead /
    // TableHeader), hairline row dividers, and the horizontal inset comes from
    // the cells' own --table-cell-px padding, so a DataTable row's hover tint
    // sweeps edge to edge (a bare row has no hover). The wrapper only
    // scrolls overflowing tables sideways (sticky cells track it as the
    // nearest scroller).
    <div
      {...wrapperProps}
      className={cn(
        "relative w-full overflow-x-auto",
        wrapperClassName,
      )}
    >
      <table
        ref={ref}
        className={cn(
          "w-full caption-bottom border-spacing-0 text-sm",
          className,
        )}
        {...props}
      />
    </div>
  ),
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    // The strong ledger rule under the header row. `!` wins over TableRow's
    // own hairline classes (header rows are TableRows too), and the hover
    // override keeps the header band from tinting like a data row.
    className={cn(
      "[&_tr]:!border-b-2 [&_tr]:!border-foreground/25 [&_tr]:hover:!bg-transparent",
      className,
    )}
    {...props}
  />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "group border-b border-border transition-colors duration-fast ease-kleaf data-[state=selected]:bg-accent-soft",
      className,
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

interface TableHeadProps extends Omit<React.ThHTMLAttributes<HTMLTableCellElement>, "align"> {
  /** Over a column of figures: the label sits at the right edge with them. */
  align?: "right";
}

const TableHead = React.forwardRef<HTMLTableCellElement, TableHeadProps>(
  ({ className, align, onClick, onKeyDown, ...props }, ref) => (
  <th
    ref={ref}
    data-kleaf-select="none"
    className={cn(
      // Eyebrow-caps ledger header: no fill, muted uppercase micro-type
      // resting on the thead's strong rule.
      "select-none whitespace-nowrap px-[var(--table-cell-px)] pb-2.5 pt-1.5 text-left align-bottom font-body text-mini font-semibold uppercase tracking-[0.08em] text-muted-foreground transition-colors duration-fast [&:has([role=checkbox])]:pr-0",
      onClick &&
        // The cell sits in a clipped frame, so its focus outline is drawn inside it.
        "cursor-pointer hover:text-foreground/80 focus-visible:-outline-offset-2",
      align === "right" && "text-right",
      className,
    )}
    onClick={onClick}
    onKeyDown={(e) => {
      if (onClick && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        onClick(e as unknown as React.MouseEvent<HTMLTableCellElement>);
      }
      onKeyDown?.(e);
    }}
    {...(onClick ? { tabIndex: 0, role: "button" } : {})}
    {...props}
  />
  ),
);
TableHead.displayName = "TableHead";

interface TableCellProps extends Omit<React.TdHTMLAttributes<HTMLTableCellElement>, "align"> {
  /** Right edge, for a cell under a right-aligned head. */
  align?: "right";
  /** A figure (quantity, money): mono digits at the right edge. */
  numeric?: boolean;
}

const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, align, numeric, ...props }, ref) => (
    <td
      ref={ref}
      data-kleaf-select="text"
      className={cn(
        "select-text px-[var(--table-cell-px)] py-[var(--table-cell-py)] align-middle font-body text-control leading-5 text-foreground [&:has([role=checkbox])]:pr-0 tabular-nums",
        (align === "right" || numeric) && "text-right",
        numeric && "font-mono",
        className,
      )}
      {...props}
    />
  ),
);
TableCell.displayName = "TableCell";

export {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
};
