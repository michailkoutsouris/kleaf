import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTableZeroState } from "@/components/ui/data-table-state";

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
