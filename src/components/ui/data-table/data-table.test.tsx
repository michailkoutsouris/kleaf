import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnFiltersState } from "@tanstack/react-table";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "@/components/ui/data-table/data-table";
import { arrIncludesExact, matchesSearch } from "@/components/ui/data-table/filters";
import { useTileFilters, type TileFilters } from "@/components/ui/data-table/tile-filters";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { setDiscreet } from "@/lib/formats";

type Row = { id: string; name: string; status: string };

const ROWS: Row[] = [
  { id: "1", name: "Alpha", status: "active" },
  { id: "2", name: "Beta", status: "inactive" },
];

function Harness({ filterRequest }: { filterRequest?: ColumnFiltersState }) {
  const table = useReactTable<Row>({
    data: ROWS,
    columns: [
      { id: "name", accessorKey: "name" },
      { id: "status", accessorKey: "status", filterFn: arrIncludesExact },
    ],
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  return (
    <DataTable table={table} filterRequest={filterRequest}>
      <div data-testid="toolbar" />
    </DataTable>
  );
}

describe("DataTable filterRequest", () => {
  it("applies a request once: a remount (a tab shown again) starts unfiltered, a new request filters again", () => {
    const request: ColumnFiltersState = [{ id: "status", value: ["inactive"] }];
    const first = render(<Harness filterRequest={request} />);
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    first.unmount();

    const again = render(<Harness filterRequest={request} />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    again.rerender(<Harness filterRequest={[{ id: "status", value: ["inactive"] }]} />);
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("refuses a request for a column the table does not have", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Harness filterRequest={[{ id: "stauts", value: ["inactive"] }]} />)).toThrow('no column "stauts"');
    vi.mocked(console.error).mockRestore();
  });
});

function TilesHarness() {
  const tiles = useTileFilters<"list" | "other">();
  return (
    <>
      <button type="button" onClick={() => tiles.show(TILE_FILTERS.inactive, "list")}>Inactive</button>
      <button type="button" onClick={() => tiles.show([], "other")}>Other tab</button>
      <Harness filterRequest={tiles.requested("list")} />
    </>
  );
}
const TILE_FILTERS = { inactive: [{ id: "status", value: ["inactive"] }] } satisfies Record<string, TileFilters>;

describe("useTileFilters", () => {
  it("asks the tab's table for a preset each time its tile is clicked, and no other tab's", async () => {
    const user = userEvent.setup();
    render(<TilesHarness />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Inactive" }));
    expect(screen.queryByText("Alpha")).toBeNull();
    // A request for another tab leaves this table's filters alone.
    await user.click(screen.getByRole("button", { name: "Other tab" }));
    expect(screen.queryByText("Alpha")).toBeNull();
  });
});

function ClickHarness({ onRowClick, onButton, rowClickable }: { onRowClick?: (row: Row) => void; onButton: () => void; rowClickable?: (row: Row) => boolean }) {
  const table = useReactTable<Row>({
    data: ROWS,
    columns: [
      { id: "name", accessorKey: "name" },
      { id: "actions", cell: () => <button type="button" onClick={onButton}>Edit</button> },
    ],
    getRowId: (row) => row.id,
    getRowCanExpand: () => true,
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <DataTable
      table={table}
      onRowClick={onRowClick}
      rowClickable={rowClickable}
      renderExpandedRow={(row) => <p>{`${row.name} lines`}</p>}
    />
  );
}

describe("DataTable row action", () => {
  it("runs the row's click on the row itself, never on a control inside it", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const onButton = vi.fn();
    render(<ClickHarness onRowClick={onRowClick} onButton={onButton} />);

    await user.click(screen.getByText("Alpha"));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
    await user.click(screen.getAllByRole("button", { name: "Edit" })[1]);
    expect(onButton).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("opens and closes an expandable row from the row when it has no click of its own", async () => {
    const user = userEvent.setup();
    render(<ClickHarness onButton={vi.fn()} />);

    await user.click(screen.getByText("Alpha"));
    expect(screen.getByText("Alpha lines")).toBeInTheDocument();
    screen.getByText("Beta").closest("tr")?.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Beta lines")).toBeInTheDocument();
    await user.click(screen.getByText("Alpha"));
    expect(screen.queryByText("Alpha lines")).toBeNull();
  });

  it("leaves a row that cannot act now without a click and out of the tab order", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<ClickHarness onRowClick={onRowClick} onButton={vi.fn()} rowClickable={(row) => row.status === "active"} />);

    await user.click(screen.getByText("Beta"));
    expect(onRowClick).not.toHaveBeenCalled();
    expect(screen.getByRole("row", { name: /Beta/ })).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("row", { name: /Alpha/ })).toHaveAttribute("tabindex", "0");
    await user.click(screen.getByText("Alpha"));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
  });
});

type Line = { id: string; name: string; amount: number };
const lines = (count: number): Line[] =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), name: `Line ${i}`, amount: i * 1.5 }));

function KitHarness({ data, onRowClick }: { data: Line[]; onRowClick?: (row: Line) => void }) {
  const table = useDataTable<Line>({
    data,
    columns: [
      { id: "name", accessorKey: "name", meta: { label: "Name", variant: "text", search: (row) => [row.name] } },
      { id: "amount", accessorKey: "amount", meta: { label: "Amount", align: "right" } },
      rowActionsColumn<Line>(() => <button type="button">Edit</button>, { buttons: 1 }),
    ],
    getRowId: (row) => row.id,
  });
  return <DataTable table={table} onRowClick={onRowClick} rowTone={(row) => (row.id === "0" ? "muted" : undefined)} />;
}

describe("useDataTable + DataTable", () => {
  it("opens on 20 rows a page and shows the page controls only when the list is longer", () => {
    const short = render(<KitHarness data={lines(20)} />);
    expect(screen.queryByText("Rows per page")).toBeNull();
    // The count stays: it is how a search tells how many rows it kept.
    expect(screen.getByText(/Showing 20 of 20/)).toBeVisible();
    short.unmount();

    render(<KitHarness data={lines(21)} />);
    expect(screen.getByText("Rows per page")).toBeVisible();
    expect(screen.getAllByRole("row")).toHaveLength(21); // header + 20
  });

  it("takes the header from meta.label, aligns figures right and marks a row's tone", () => {
    render(<KitHarness data={lines(2)} />);
    expect(screen.getByRole("button", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByText("1.5").closest("td")).toHaveClass("text-right");
    expect(screen.getByText("Line 0").closest("tr")).toHaveAttribute("data-dt-tone", "muted");
  });

  it("leaves the row's click alone on the actions cell, buttons or not", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<KitHarness data={lines(1)} onRowClick={onRowClick} />);
    // The gap between the buttons: the button group itself.
    await user.click(screen.getByRole("button", { name: "Edit" }).parentElement!);
    expect(onRowClick).not.toHaveBeenCalled();
  });
});

describe("matchesSearch", () => {
  it("finds a term in any field, and an amount written as 0.00", () => {
    expect(matchesSearch("  ALP ", ["Alpha", null])).toBe(true);
    expect(matchesSearch("12.5", ["x"], [12.5])).toBe(true);
    expect(matchesSearch("12.5", ["x"], [null, undefined])).toBe(false);
    expect(matchesSearch("", [])).toBe(true);
    expect(matchesSearch("φιλτρο", ["Φίλτρο λαδιού"])).toBe(true);
  });

  it("leaves amounts out in discreet mode", () => {
    setDiscreet(true);
    try {
      expect(matchesSearch("12.5", ["x"], [12.5])).toBe(false);
    } finally {
      setDiscreet(false);
    }
  });
});

describe("useDataTable search", () => {
  it("finds a phone in searchPhones however it is spaced or prefixed", () => {
    const people = [
      { id: "1", name: "Ann", phone: "+306912345678" },
      { id: "2", name: "Bob", phone: null },
    ];
    const { result } = renderHook(() =>
      useDataTable({
        data: people,
        getRowId: (row) => row.id,
        columns: [{ id: "name", accessorKey: "name", meta: { search: (row) => [row.name], searchPhones: (row) => [row.phone] } }],
      }),
    );
    const found = (term: string) => {
      act(() => result.current.getColumn("name")!.setFilterValue(term));
      return result.current.getFilteredRowModel().rows.map((row) => row.id);
    };

    expect(found("691 234 5678")).toEqual(["1"]);
    expect(found("bob")).toEqual(["2"]);
  });
});
