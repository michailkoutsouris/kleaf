import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DataTablePagination } from "@/components/ui/data-table-pagination";

describe("DataTablePagination", () => {
  it("renders the current visible range", () => {
    render(
      <DataTablePagination
        page={2}
        pageSize={25}
        totalItems={80}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    );

    expect(screen.getByText("26-50")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
    expect(screen.getByText("2/4")).toBeInTheDocument();
  });

  it("disables previous and next at the edges", () => {
    const { rerender } = render(
      <DataTablePagination
        page={1}
        pageSize={50}
        totalItems={80}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Previous page")).toBeDisabled();
    expect(screen.getByLabelText("Next page")).not.toBeDisabled();

    rerender(
      <DataTablePagination
        page={2}
        pageSize={50}
        totalItems={80}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Previous page")).not.toBeDisabled();
    expect(screen.getByLabelText("Next page")).toBeDisabled();
  });

  it("calls page and page-size handlers", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();

    render(
      <DataTablePagination
        page={1}
        pageSize={25}
        totalItems={80}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />,
    );

    await user.click(screen.getByLabelText("Next page"));
    await user.click(screen.getByRole("button", { name: "50" }));

    expect(onPageChange).toHaveBeenCalledWith(2);
    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });
});
