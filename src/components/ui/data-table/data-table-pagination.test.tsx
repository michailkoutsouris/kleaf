import { render, screen } from "@testing-library/react";
import { getCoreRowModel, getPaginationRowModel, useReactTable } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import { DataTablePagination } from "@/components/ui/data-table/data-table-pagination";

function Harness() {
  const table = useReactTable({
    data: [{ name: "Alpha" }],
    columns: [{ accessorKey: "name" }],
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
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
