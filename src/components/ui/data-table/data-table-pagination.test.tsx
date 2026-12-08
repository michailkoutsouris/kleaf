import { render, screen } from "@testing-library/react";
import { getCoreRowModel, getPaginationRowModel, useReactTable } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import { DataTablePagination } from "@/components/ui/data-table/data-table-pagination";

// Longer than one page, so the page controls show.
const rows = Array.from({ length: 25 }, (_, index) => ({ name: `Line ${index}` }));

function Harness() {
  const table = useReactTable({
    data: rows,
    columns: [{ accessorKey: "name" }],
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });
  return <DataTablePagination table={table} />;
}

describe("DataTablePagination", () => {
  it("names the rows-per-page select by the label shown beside it", () => {
    render(<Harness />);

    expect(screen.getByText("Rows per page")).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toBeInTheDocument();
  });
});
