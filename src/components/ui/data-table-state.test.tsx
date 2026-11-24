import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  DataTableStateRow,
  DataTableZeroState,
} from "@/components/ui/data-table-state";
import { Table, TableBody } from "@/components/ui/table";

const renderRow = (ui: React.ReactNode) =>
  render(
    <Table>
      <TableBody>{ui}</TableBody>
    </Table>,
  );

describe("DataTableStateRow", () => {
  it("spans every column so the message stays centered under the header", () => {
    renderRow(<DataTableStateRow state="empty" colSpan={5} />);

    expect(screen.getByRole("cell")).toHaveAttribute("colspan", "5");
  });

  it("falls back to a default message per state", () => {
    const { unmount } = renderRow(<DataTableStateRow state="loading" colSpan={2} />);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    unmount();

    renderRow(<DataTableStateRow state="empty" colSpan={2} />);
    expect(screen.getByText("No results found.")).toBeInTheDocument();
  });

  it("tints only the error state destructively", () => {
    const { unmount } = renderRow(<DataTableStateRow state="error" colSpan={2} />);
    expect(screen.getByRole("cell")).toHaveClass("text-destructive");
    unmount();

    renderRow(<DataTableStateRow state="empty" colSpan={2} />);
    expect(screen.getByRole("cell")).not.toHaveClass("text-destructive");
  });

  it("prefers children over message, and message over the default", () => {
    const { unmount } = renderRow(
      <DataTableStateRow state="empty" colSpan={2} message="from message">
        from children
      </DataTableStateRow>,
    );
    expect(screen.getByText("from children")).toBeInTheDocument();
    expect(screen.queryByText("from message")).not.toBeInTheDocument();
    unmount();

    renderRow(
      <DataTableStateRow state="empty" colSpan={2} message="from message" />,
    );
    expect(screen.getByText("from message")).toBeInTheDocument();
    expect(screen.queryByText("No results found.")).not.toBeInTheDocument();
  });
});

describe("DataTableZeroState", () => {
  it("renders the title, description and action outside any table", () => {
    render(
      <DataTableZeroState
        title="No locations yet"
        description="Create your first location."
        action={<button type="button">Add location</button>}
      />,
    );

    expect(screen.getByText("No locations yet")).toBeInTheDocument();
    expect(screen.getByText("Create your first location.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add location" }),
    ).toBeInTheDocument();
    // It replaces the whole table, so it must not emit table markup.
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("works without a description or action", () => {
    render(<DataTableZeroState title="Nothing here" />);

    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
