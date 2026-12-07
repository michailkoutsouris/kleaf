import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnFiltersState } from "@tanstack/react-table";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "@/components/ui/data-table/data-table";
import { arrIncludesExact } from "@/components/ui/data-table/filters";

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
    <DataTable table={table} filterRequest={filterRequest} hidePagination>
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
      hidePagination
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

  it("leaves a row that cannot act now without a click or a pointer", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<ClickHarness onRowClick={onRowClick} onButton={vi.fn()} rowClickable={(row) => row.status === "active"} />);

    await user.click(screen.getByText("Beta"));
    expect(onRowClick).not.toHaveBeenCalled();
    expect(screen.getByText("Beta").closest("tr")).not.toHaveClass("cursor-pointer");
    await user.click(screen.getByText("Alpha"));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
  });
});
