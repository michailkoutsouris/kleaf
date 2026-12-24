import { act, render } from "@testing-library/react";
import type { ColumnDef, Table } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import { DataTable } from "@/components/ui/data-table/data-table";
import { tableCsv } from "@/components/ui/data-table/table-csv";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn, selectColumn } from "@/components/ui/data-table-actions";

type Row = { id: string; name: string; status: string; price: number; notes: string; currency?: string | null };

const ROWS: Row[] = Array.from({ length: 25 }, (_, index) => ({
  id: String(index),
  name: `Item ${String(index).padStart(2, "0")}`,
  status: index % 2 ? "inactive" : "active",
  price: index + 0.5,
  notes: `note ${index}`,
}));

const COLUMNS: ColumnDef<Row>[] = [
  selectColumn<Row>((row) => row.name),
  { id: "expand", cell: () => null },
  { id: "name", accessorKey: "name", meta: { label: "Name" } },
  {
    id: "status",
    accessorKey: "status",
    filterFn: arrIncludesExact,
    meta: {
      label: "Status filter",
      headerLabel: "Status",
      options: [
        { value: "active", label: "Active" },
        { value: "inactive", label: "Inactive" },
      ],
    },
  },
  { id: "price", accessorKey: "price", meta: { label: "Price", money: true } },
  { id: "shout", accessorKey: "name", meta: { label: "Shout", exportValue: (row) => row.name.toUpperCase() } },
  { id: "notes", accessorKey: "notes", meta: { label: "Notes" } },
  rowActionsColumn<Row>(() => <button type="button">Edit</button>),
];

function Harness({ onTable }: { onTable: (table: Table<Row> | null) => void }) {
  const table = useDataTable({
    data: ROWS,
    columns: COLUMNS,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: true }],
      columnVisibility: { notes: false },
      pagination: { pageIndex: 0, pageSize: 5 },
    },
  });
  return <DataTable table={table} instanceRef={onTable} />;
}

describe("tableCsv", () => {
  it("writes the visible columns under their header text, the filtered rows in the current sort, every page", () => {
    let table: Table<Row> | null = null;
    render(<Harness onTable={(instance) => (table = instance)} />);
    expect(table).not.toBeNull();
    act(() => table!.getColumn("status")!.setFilterValue(["active"]));

    // The page shows 5 rows; the export holds all of them.
    expect(table!.getRowModel().rows).toHaveLength(5);
    const { headers, rows } = tableCsv(table!);
    // No ticks, no expand button, no hidden column, no actions; the short header, not the filter's name.
    expect(headers).toEqual(["Name", "Status", "Price", "Shout"]);
    // 13 active rows across three pages of 5, newest name first.
    expect(rows).toHaveLength(13);
    expect(rows[0]).toEqual(["Item 24", "Active", "24.50", "ITEM 24"]);
    expect(rows.at(-1)).toEqual(["Item 00", "Active", "0.50", "ITEM 00"]);
  });

  it("leaves out the rows the include test rejects", () => {
    let table: Table<Row> | null = null;
    render(<Harness onTable={(instance) => (table = instance)} />);

    const { rows } = tableCsv(table!, (row) => row.status === "active");
    expect(rows).toHaveLength(13);
    expect(rows.every((row) => row[1] === "Active")).toBe(true);
  });

  it("leaves out a column that starts hidden until it is shown under Columns", () => {
    let table: Table<Row> | null = null;
    render(<Harness onTable={(instance) => (table = instance)} />);
    expect(tableCsv(table!).headers).not.toContain("Notes");

    act(() => table!.getColumn("notes")!.toggleVisibility(true));
    const { headers, rows } = tableCsv(table!);
    expect(headers).toEqual(["Name", "Status", "Price", "Shout", "Notes"]);
    expect(rows[0]).toEqual(["Item 24", "Active", "24.50", "ITEM 24", "note 24"]);
  });

  it("writes amounts in the business currency's decimals", () => {
    let table: Table<Row> | null = null;
    render(<Harness onTable={(instance) => (table = instance)} />);
    expect(tableCsv(table!, undefined, "JPY").rows[0][2]).toBe("25");
    expect(tableCsv(table!, undefined, "KWD").rows[0][2]).toBe("24.500");
  });

  it("prefers a row's own currency over the business currency for money columns", () => {
    const mixed: Row[] = [
      { id: "1", name: "Item 01", status: "active", price: 12.345, notes: "", currency: "KWD" },
      { id: "2", name: "Item 02", status: "active", price: 1000, notes: "", currency: "JPY" },
      { id: "3", name: "Item 03", status: "active", price: 9.5, notes: "", currency: null },
    ];
    let table: Table<Row> | null = null;
    function MixedHarness() {
      const instance = useDataTable({ data: mixed, columns: COLUMNS, getRowId: (row) => row.id });
      return <DataTable table={instance} instanceRef={(t) => (table = t)} />;
    }
    render(<MixedHarness />);
    expect(tableCsv(table!, undefined, "GBP").rows.map((r) => r[2])).toEqual(["12.345", "1000", "9.50"]);
  });
});
