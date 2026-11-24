import type { ComponentType } from "react";
import type { RowData } from "@tanstack/react-table";

/* ── DiceUI data-table types, adapted (locations preview) ─────────────
   Column `meta` drives the toolbar: `label` names the column in menus,
   `variant` picks the filter control, `options` feeds faceted filters. */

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

export type DataTableFilterVariant =
  | "text"
  | "select"
  | "multiSelect"
  | "range";

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData extends RowData, TValue> {
    label?: string;
    placeholder?: string;
    variant?: DataTableFilterVariant;
    options?: DataTableOption[];
    /** Formats a `range` filter's numeric endpoints (e.g. as currency).
     *  Bounds come from getFacetedMinMaxValues(), so tables using `range`
     *  must include that row model. */
    rangeFormatter?: (value: number) => string;
  }
}
