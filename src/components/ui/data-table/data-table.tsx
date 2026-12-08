import {
  flexRender,
  type Column,
  type ColumnFiltersState,
  type Table as TanstackTable,
} from "@tanstack/react-table";
import * as React from "react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { DataTablePagination } from "./data-table-pagination";
import {
  DATA_TABLE_GRID_CLASS,
  DATA_TABLE_HEAD_CELL_CLASS,
  DATA_TABLE_TRUNCATE_CLASS,
} from "./data-table-styles";
import { ErrorState } from "@/components/ui/state";

/* ── THE list table (DiceUI composition, adapted) ─────────────────────
   The TanStack composition is DiceUI's; rendering flows through the
   platform's table primitives. This is the ONE look every list table
   gets — there is no variant to opt out of:

   • A bordered frame; the header carries NO band — it reads as the
     first row, sitting on the same hairline border every other row and
     the frame use, so the whole table is one uniform edge color. Header
     labels are the table's largest body type, bold, in sentence case
     (no eyebrow caps).
   • Borders are PER-CELL (border-separate) — with collapsed borders the
     header rule lives on the row layer and visibly slides beneath a
     pinned column during horizontal scroll.
   • Sticky columns via TanStack column pinning (the shadcn/data-table29
     recipe), declared per table as initialState.columnPinning —
     normally { right: ["actions"] } so row actions never scroll away. A
     pinned cell is a FROSTED-GLASS panel (index.css, keyed on
     [data-dt-pinned]): a translucent surface + backdrop blur, so the
     columns scrolling under it stay visible through it, blurred, rather
     than being masked. Once that side is scrolled to its end nothing sits
     under the column any more, so the glass switches off entirely (plain
     opaque cell) — driven by the data-dt-scroll-* flags below.
   • Row actions are always-visible buttons in an "actions" column
     (rowActionsColumn), three at most, the rest in a More actions menu.
     Rows with `onRowClick` show a pointer; the row hover tint is the only
     affordance — no text underline.
   • Column meta places the cells: `align: "right"` for figures,
     `truncate` for long text (one width, the whole text in the tooltip).
   • `rowTone` gives a row a state colour (muted, attention) that its
     pinned cell repeats (index.css, keyed on data-dt-tone).

   Controls (search/filters/columns) come from DataTableToolbar, passed as
   children. The footer always counts the rows; its page controls show
   only when the list is longer than a page.

   STATES, all drawn here so every list has them (DESIGN.md, "List page"):
   • loading (`loading`): the header stays and the body is skeleton rows;
   • error (`error`): one message in the body, with Try again (`onRetry`);
   • no match: the filtered-empty line (`emptyContent`);
   • a new row: a table with `getRowId` washes a row that was not there on
     the last render with the accent for a moment (`.kleaf-row-in`);
   • a row on its way out (`pendingRowIds`): dimmed and inert until the
     list is read again.
   The dataset being empty altogether is the page's (ZeroState). */

/** How many rows may arrive at once and still read as "just added": more is a reload. */
const MAX_NEW_ROWS = 3;

/** The ids of rows that were not in the table on its previous render. */
function useNewRowIds<TData>(table: TanstackTable<TData>, active: boolean) {
  const known = React.useRef<Set<string> | null>(null);
  const ids = table.getCoreRowModel().rows.map((row) => row.id);
  const fresh = new Set<string>();
  if (active && known.current) {
    for (const id of ids) if (!known.current.has(id)) fresh.add(id);
  }
  React.useEffect(() => {
    // The first rows a table shows are its starting point, not additions.
    if (active && (known.current || ids.length > 0)) known.current = new Set(ids);
  });
  return fresh.size > 0 && fresh.size <= MAX_NEW_ROWS ? fresh : null;
}

/** What a row's click leaves alone: the row's own controls, and what they open in a portal (a menu, a popover). */
const ROW_CONTROL = "a, button, input, select, textarea, label, [role='button'], [role='checkbox'], [role='switch'], [role='menuitem'], [role='option'], [data-row-click-ignore]";

function isOwnRowClick(event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target)) return false;
  const control = target.closest(ROW_CONTROL);
  return !control || !event.currentTarget.contains(control);
}

/** TanStack's fallback column width — meaningless as a real size. */
const DEFAULT_COLUMN_SIZE = 150;

/** A column's declared width, or nothing when it never asked for one. */
function declaredWidth<TData>(column: Column<TData, unknown>) {
  const size = column.getSize();
  return size === DEFAULT_COLUMN_SIZE ? undefined : size;
}

/** A tone's row colours. The pinned cell repeats them from data-dt-tone
 *  (index.css): keep the two in step (warning at 5% on hover). */
const ROW_TONE_CLASS: Record<DataTableRowTone, string> = {
  muted: "bg-fill-sunken text-muted-foreground hover:bg-fill-hover",
  attention: "hover:bg-warning/5",
};

function getPinningStyles<TData>(
  column: Column<TData, unknown>,
): React.CSSProperties | undefined {
  const isPinned = column.getIsPinned();
  if (!isPinned) return undefined;
  return {
    position: "sticky",
    left: isPinned === "left" ? `${column.getStart("left")}px` : undefined,
    right: isPinned === "right" ? `${column.getAfter("right")}px` : undefined,
    // Only honor a DECLARED width; forcing the 150px fallback would stretch
    // action columns that never asked for a size.
    width: declaredWidth(column),
    zIndex: 1,
  };
}

/** Tracks the scroll container's horizontal position so a pinned column's
 *  frosted glass switches OFF once nothing sits under it any more: the
 *  right-pinned column at the right end, the left-pinned at the start. No
 *  overflow ⇒ both ends reached ⇒ plain opaque cells on either side. */
function usePinnedScrollFlags(
  tableRef: React.RefObject<HTMLTableElement | null>,
) {
  React.useEffect(() => {
    const table = tableRef.current;
    const scroller = table?.parentElement;
    if (!table || !scroller) return;

    const update = () => {
      const hasOverflow = scroller.scrollWidth - scroller.clientWidth > 1;
      const atStart = scroller.scrollLeft <= 1;
      const atEnd =
        scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
      scroller.setAttribute(
        "data-dt-scroll-start",
        !hasOverflow || atStart ? "true" : "false",
      );
      scroller.setAttribute(
        "data-dt-scroll-end",
        !hasOverflow || atEnd ? "true" : "false",
      );
    };

    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(scroller);
    observer?.observe(table);
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      observer?.disconnect();
      scroller.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [tableRef]);
}

/** A row's state colour: `muted` (a row that is only a suggestion), `attention` (a record that is off). */
export type DataTableRowTone = "muted" | "attention";

interface DataTableProps<TData> extends React.ComponentProps<"div"> {
  table: TanstackTable<TData>;
  /** Extra text for the pagination's summary slot (e.g. entity naming). */
  summaryLabel?: string;
  /**
   * The row's click: its most obvious action (open it, or edit it). Clicks on the row's own buttons,
   * links and fields, and in what they open, are theirs. A table without one whose rows expand
   * (`renderExpandedRow`) opens and closes the row on its click.
   */
  onRowClick?: (row: TData) => void;
  /** Whether a row's click does anything now (a closed record whose actions are all off does not). */
  rowClickable?: (row: TData) => boolean;
  /** A row's state colour, repeated on its pinned cell. */
  rowTone?: (row: TData) => DataTableRowTone | undefined;
  /** The filtered-empty line, when "No results found" says too little. */
  emptyContent?: React.ReactNode;
  /** Optional detail content rendered in a full-width row when TanStack marks
   *  the corresponding data row as expanded. */
  renderExpandedRow?: (
    row: TData,
    visibleColumnCount: number,
  ) => React.ReactNode;
  /** The first load is running: skeleton rows under the real header. */
  loading?: boolean;
  /** The load failed and there is nothing to show: the reason, in the body. */
  error?: React.ReactNode;
  /** Shown as "Try again" with `error`. */
  onRetry?: () => void;
  /** Rows being removed or saved: dimmed and inert until the list is read again (row ids, see `getRowId`). */
  pendingRowIds?: ReadonlySet<string>;
  /** Filters set from outside the table (a metric tile's click): each new array replaces the column filters, shown in the toolbar like any other. */
  filterRequest?: ColumnFiltersState;
  /** Hands the page this table (null once it unmounts), for an export outside it (`downloadTableCsv`). */
  instanceRef?: React.Ref<TanstackTable<TData>>;
}

// Requests already applied: a tab that remounts (Radix unmounts hidden tabs) must not bring back a filter the person cleared.
const appliedFilterRequests = new WeakSet<ColumnFiltersState>();

const SKELETON_ROWS = 8;
const SKELETON_WIDTHS = ["w-32", "w-44", "w-24", "w-20", "w-28", "w-16"];

export function DataTable<TData>({
  table,
  summaryLabel,
  onRowClick,
  rowClickable,
  rowTone,
  emptyContent,
  renderExpandedRow,
  loading = false,
  error,
  onRetry,
  pendingRowIds,
  filterRequest,
  instanceRef,
  children,
  className,
  ...props
}: DataTableProps<TData>) {
  const tableRef = React.useRef<HTMLTableElement>(null);
  React.useImperativeHandle(instanceRef, () => table, [table]);
  React.useEffect(() => {
    if (!filterRequest || appliedFilterRequests.has(filterRequest)) return;
    appliedFilterRequests.add(filterRequest);
    table.setColumnFilters(filterRequest);
    table.setPageIndex(0);
    // A new request is a new array; the table instance is the page's own.
  }, [filterRequest]);
  usePinnedScrollFlags(tableRef);
  // Only a table that names its rows can tell a new row from a re-sorted one.
  const newRowIds = useNewRowIds(table, !loading && Boolean(table.options.getRowId));
  const columnCount = table.getVisibleLeafColumns().length;

  const tableNode = (
    // The FRAME (border + radius + surface) and the SCROLLER are deliberately
    // two different elements. On one element the horizontal scrollbar is laid
    // out inside the border box and paints straight over the bottom border;
    // with the border out here the scrollbar stays wholly inside the frame,
    // and overflow-hidden clips it to the rounded corners. rounded-lg matches
    // Card (and so MetricTile), so the table's corners equal the metric tiles'.
    <div
      className="kleaf-dt-frame min-w-0 overflow-hidden rounded-lg border-hairline border-border"
      aria-busy={loading || undefined}
    >
      <Table
        ref={tableRef}
        // The scroller: horizontal only. overflow-y-hidden keeps any 1px
        // rounding from spawning a phantom vertical scrollbar (overflow-x-auto
        // would otherwise compute overflow-y to auto).
        wrapperClassName="overflow-y-hidden"
        // Per-cell border model: sticky cells keep their own rules. The header
        // and row dividers share the same hairline. Expanded detail tables
        // reuse this exact grid contract through data-table-styles.ts.
        className={DATA_TABLE_GRID_CLASS}
      >
        <TableHeader className="[&_tr]:!border-b-0">
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="!border-b-0">
              {headerGroup.headers.map((header) => {
                return (
                  <TableHead
                    key={header.id}
                    colSpan={header.colSpan}
                    className={cn(
                      DATA_TABLE_HEAD_CELL_CLASS,
                      header.column.columnDef.meta?.align === "right" && "text-right",
                    )}
                    data-dt-pinned={header.column.getIsPinned() || undefined}
                    style={{
                      width: declaredWidth(header.column),
                      ...getPinningStyles(header.column),
                    }}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: SKELETON_ROWS }, (_, row) => (
              <TableRow key={`loading-${row}`} className="!border-b-0" aria-hidden="true">
                {Array.from({ length: columnCount }, (_, column) => (
                  <TableCell key={column}>
                    <Skeleton className={cn("h-3", SKELETON_WIDTHS[(row + column * 2) % SKELETON_WIDTHS.length])} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : error && !table.getRowModel().rows?.length ? (
            <TableRow className="!border-b-0">
              <TableCell colSpan={columnCount} className="p-0">
                <ErrorState message={error} onRetry={onRetry} />
              </TableCell>
            </TableRow>
          ) : table.getRowModel().rows?.length ? (
            table.getRowModel().rows.map((row) => {
              const cells = row.getVisibleCells().map((cell) => {
                const meta = cell.column.columnDef.meta;
                const content = flexRender(cell.column.columnDef.cell, cell.getContext());
                const value = meta?.tooltip ? meta.tooltip(row.original) : cell.getValue();
                return (
                  <TableCell
                    key={cell.id}
                    // Pinned-cell backgrounds (the opaque, per-state match of the
                    // row) and the overflow edge shadow live in index.css keyed on
                    // [data-dt-pinned] — see .kleaf-dt-* rules.
                    data-dt-pinned={cell.column.getIsPinned() || undefined}
                    style={getPinningStyles(cell.column)}
                    // One line per row: a narrow window scrolls the table sideways
                    // instead of wrapping; long text truncates in its own cell.
                    className={cn("whitespace-nowrap", meta?.align === "right" && "text-right")}
                  >
                    {meta?.truncate ? (
                      <div className={DATA_TABLE_TRUNCATE_CLASS} title={typeof value === "string" && value ? value : undefined}>
                        {content}
                      </div>
                    ) : (
                      content
                    )}
                  </TableCell>
                );
              });
              // A row's click: the table's own, else opening or closing the row when it expands.
              const rowAction = onRowClick
                ? rowClickable && !rowClickable(row.original)
                  ? undefined
                  : () => onRowClick(row.original)
                : renderExpandedRow && row.getCanExpand()
                  ? () => row.toggleExpanded()
                  : undefined;
              const tone = rowTone?.(row.original);
              const tableRow = (
                <TableRow
                  key={row.id}
                  data-dt-tone={tone}
                  // Lets a dialog opened from this row find its button again if the row re-rendered (ui/return-focus.ts).
                  data-row-id={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  data-row-pending={pendingRowIds?.has(row.id) || undefined}
                  aria-busy={pendingRowIds?.has(row.id) || undefined}
                  className={cn(
                    "!border-b-0",
                    tone ? ROW_TONE_CLASS[tone] : "hover:bg-fill-hover",
                    newRowIds?.has(row.id) && "kleaf-row-in",
                    rowAction && "cursor-pointer",
                  )}
                  onClick={
                    rowAction
                      ? (event) => {
                          if (isOwnRowClick(event)) rowAction();
                        }
                      : undefined
                  }
                  tabIndex={rowAction ? 0 : undefined}
                  aria-expanded={!onRowClick && rowAction ? row.getIsExpanded() : undefined}
                  onKeyDown={
                    rowAction
                      ? (event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            rowAction();
                          }
                        }
                      : undefined
                  }
                >
                  {cells}
                </TableRow>
              );
              const expandedRow =
                renderExpandedRow && row.getIsExpanded() ? (
                  <TableRow
                    key={`${row.id}-expanded`}
                    className="!border-b-0"
                  >
                    <TableCell colSpan={cells.length} className="p-0">
                      {renderExpandedRow(row.original, cells.length)}
                    </TableCell>
                  </TableRow>
                ) : null;

              return expandedRow ? [tableRow, expandedRow] : tableRow;
            })
          ) : (
            <TableRow>
              <TableCell
                colSpan={columnCount}
                className="py-8 text-center text-sm text-muted-foreground"
              >
                {emptyContent ?? t("No results found")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-3", className)} {...props}>
      {children}
      {tableNode}
      {loading ? null : (
        <DataTablePagination table={table} summaryLabel={summaryLabel} />
      )}
    </div>
  );
}
