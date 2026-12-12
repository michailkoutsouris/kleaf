const DATA_TABLE_HEAD_CELL_CLASS =
  "kleaf-dt-head py-2 align-middle text-control font-medium normal-case tracking-body text-muted-foreground";

const DATA_TABLE_GRID_CLASS = [
  "border-separate border-spacing-0",
  "[&_thead_th]:border-b-hairline [&_thead_th]:border-border",
  "[&_tbody_td]:border-b-hairline [&_tbody_td]:border-border",
  "[&_tbody_tr:last-child_td]:border-b-0",
].join(" ");

/** The one width long text is cut at (column meta `truncate`, or a cell that builds its own tooltip). */
const DATA_TABLE_TRUNCATE_CLASS = "max-w-[18rem] truncate";

export { DATA_TABLE_GRID_CLASS, DATA_TABLE_HEAD_CELL_CLASS, DATA_TABLE_TRUNCATE_CLASS };
