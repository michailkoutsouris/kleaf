import { render, screen } from "@testing-library/react";
import { getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnFiltersState } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import { DataTable } from "@/components/ui/data-table/data-table";
import { arrIncludesExact } from "@/components/ui/data-table/filters";

type Row = { id: string; name: string; status: string };

const ROWS: Row[] = [
  { id: "1", name: "Alpha", status: "active" },
  { id: "2", name: "Beta", status: "inactive" },
];

function Harness({ filterRequest, wide }: { filterRequest?: ColumnFiltersState; wide?: boolean }) {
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
    <DataTable table={table} filterRequest={filterRequest} wide={wide} hidePagination>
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

describe("DataTable wide", () => {
  it("lets only the frame leave the content column, never the toolbar beside it", () => {
    const { rerender } = render(<Harness wide />);
    const frame = screen.getByRole("table").closest(".korvin-dt-frame")!;
    expect(frame).toHaveClass("korvin-bleed");
    expect(screen.getByTestId("toolbar").closest(".korvin-bleed")).toBeNull();

    rerender(<Harness />);
    expect(screen.getByRole("table").closest(".korvin-dt-frame")).not.toHaveClass("korvin-bleed");
  });
});
