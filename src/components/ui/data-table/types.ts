import type { ComponentType } from "react";
import type { RowData } from "@tanstack/react-table";

/* DiceUI's data-table types, adapted. Column `meta` drives the toolbar and
   the cells: `label` names the column (its header and its menus), `variant`
   picks the filter control, `options` feeds faceted filters,
   `align`/`truncate` place the cell, `search` feeds the toolbar's search. */

export interface DataTableOption {
  label: string;
  value: string;
  icon?: ComponentType<{ className?: string }>;
  /** A color swatch shown before the label (e.g. a calendar's color). */
  color?: string;
  /** A precomputed count shown at the row end (standalone FilterToolbar);
   *  column-driven filters derive counts from faceted values instead. */
  count?: number;
}

type DataTableFilterVariant =
  | "text"
  | "select"
  | "multiSelect"
  | "range";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- a module augmentation repeats the interface's type parameters
  interface ColumnMeta<TData extends RowData, TValue> {
    label?: string;
    /** The header's text when it is shorter than `label`, which still names the column's filter and menus. */
    headerLabel?: string;
    /** The column's value in the table's CSV export, when the accessor's value is not what the cell says. */
    exportValue?: (row: TData) => string | number | null | undefined;
    placeholder?: string;
    variant?: DataTableFilterVariant;
    options?: DataTableOption[];
    /** Formats a `range` filter's numeric endpoints (e.g. as currency).
     *  Bounds come from the column's faceted min/max (useDataTable includes it). */
    rangeFormatter?: (value: number) => string;
    /** The column's figures are amounts: discreet mode drops its range filter,
     *  which would give them away a step at a time. */
    money?: boolean;
    /** Figures: the head and the cells sit at the right edge. */
    align?: "right";
    /** Long text: cut at the kit's one width with an ellipsis, the whole text in its tooltip. */
    truncate?: boolean;
    /** A truncated cell's tooltip when the shown text is not the column's value (e.g. an id rendered as a name). */
    tooltip?: (row: TData) => string;
    /** On the search column: what the toolbar's search reads for a row
     *  (useDataTable builds the filter from it). */
    search?: (row: TData) => unknown[];
    /** Amounts the search also matches (as 0.00), never in discreet mode. */
    searchAmounts?: (row: TData) => unknown[];
    /** Phone numbers the search also finds however they are spaced or prefixed ("691 234 5678" finds "+306912345678"). */
    searchPhones?: (row: TData) => Array<string | null | undefined>;
  }
}
