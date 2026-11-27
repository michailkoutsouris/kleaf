const DATA_TABLE_HEAD_CELL_CLASS =
  "korvin-dt-head py-2 align-middle text-[0.8125rem] font-medium normal-case tracking-normal text-muted-foreground";

const DATA_TABLE_GRID_CLASS = [
  "border-separate border-spacing-0",
  "[&_thead_th]:border-b [&_thead_th]:border-border",
  "[&_tbody_td]:border-b [&_tbody_td]:border-border",
  "[&_tbody_tr:last-child_td]:border-b-0",
].join(" ");

export { DATA_TABLE_GRID_CLASS, DATA_TABLE_HEAD_CELL_CLASS };
