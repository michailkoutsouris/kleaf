import * as React from "react";

import { cn } from "@/lib/utils";

interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  /**
   * Optional className applied to the outer wrapper <div>. Use this to
   * override the default surface (border, rounded corners, shadow) for
   * one-off table designs without forking the primitive.
   */
  wrapperClassName?: string;
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, wrapperClassName, ...props }, ref) => (
    // Ledger-sheet look: the table sits OPEN on its page — no card box, no
    // border, no fill. Eyebrow-caps headers over one strong rule (TableHead /
    // TableHeader), hairline row dividers, and the horizontal inset comes from
    // the cells' own --table-cell-px padding, so a list row's hover tint
    // sweeps edge to edge (only `DataTable` rows tint: a bare row does nothing on a click). The wrapper only provides horizontal scrolling for
    // overflowing tables (sticky cells track it as the nearest scroller).
    <div
      className={cn(
        "kleaf-table-surface relative w-full overflow-x-auto",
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

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t-2 border-foreground/25 font-medium [&>tr]:last:border-b-0",
      className,
    )}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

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

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, onClick, onKeyDown, ...props }, ref) => (
  <th
    ref={ref}
    data-kleaf-select="none"
    className={cn(
      // Eyebrow-caps ledger header: no fill, muted uppercase micro-type
      // resting on the thead's strong rule.
      "select-none whitespace-nowrap px-[var(--table-cell-px)] pb-2.5 pt-1.5 text-left align-bottom font-body text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted-foreground transition-colors duration-fast [&:has([role=checkbox])]:pr-0",
      onClick &&
        // The cell sits in a clipped frame, so its focus outline is drawn inside it.
        "cursor-pointer hover:text-foreground/80 focus-visible:-outline-offset-2",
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
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    data-kleaf-select="text"
    className={cn(
      "select-text px-[var(--table-cell-px)] py-[var(--table-cell-py)] align-middle font-body text-control leading-5 text-foreground [&:has([role=checkbox])]:pr-0 tabular-nums",
      className,
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
};
