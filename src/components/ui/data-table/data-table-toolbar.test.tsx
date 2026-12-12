import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  getCoreRowModel,
  getFacetedMinMaxValues,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { installKeyboardLayer } from "@/lib/keyboard-macros";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import "@/components/ui/data-table/types";

interface Row {
  id: string;
  name: string;
  status: string;
}

const ROWS: Row[] = [
  { id: "1", name: "Alpha", status: "active" },
  { id: "2", name: "Beta", status: "inactive" },
  { id: "3", name: "Gamma", status: "active" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

/** Renders the toolbar over a real TanStack table and exposes the rows. */
function Harness({
  withFilter = true,
  withSearch = true,
  exportName,
  rows = ROWS,
  options = STATUS_OPTIONS,
}: {
  withFilter?: boolean;
  withSearch?: boolean;
  exportName?: string;
  rows?: Row[];
  options?: { value: string; label: string }[];
}) {
  const columns: ColumnDef<Row>[] = [
    {
      id: "name",
      accessorKey: "name",
      filterFn: (row, _id, value) =>
        row.original.name.toLowerCase().includes(String(value).toLowerCase()),
      meta: withSearch
        ? { label: "Name", variant: "text", placeholder: "Search rows..." }
        : { label: "Name" },
      enableHiding: false,
    },
    {
      id: "status",
      accessorKey: "status",
      filterFn: arrIncludesExact,
      meta: withFilter
        ? {
            label: "Status",
            variant: "multiSelect",
            options,
          }
        : { label: "Status" },
    },
  ];

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  return (
    <div>
      <DataTableToolbar table={table} exportName={exportName} />
      <ul data-testid="rows">
        {table.getRowModel().rows.map((row) => (
          <li key={row.id}>{row.original.name}</li>
        ))}
      </ul>
    </div>
  );
}

const downloadCsv = vi.hoisted(() => vi.fn());
vi.mock("@/lib/csv-export", () => ({ downloadCsv }));

describe("the toolbar's CSV export", () => {
  it("shows when the table is named and saves what the table shows under that name", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    unmount();

    render(<Harness exportName="widgets" />);
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(downloadCsv).toHaveBeenCalledWith(expect.stringMatching(/^kleaf-widgets-\d{4}-\d{2}-\d{2}\.csv$/), ["Name", "Status"], [["Alpha", "Active"], ["Beta", "Inactive"], ["Gamma", "Active"]]);
  });
});

const visibleNames = () =>
  within(screen.getByTestId("rows"))
    .getAllByRole("listitem")
    .map((node) => node.textContent);

interface AmountRow {
  id: string;
  name: string;
  amount: number;
}

const AMOUNT_ROWS: AmountRow[] = [
  { id: "1", name: "Alpha", amount: 10 },
  { id: "2", name: "Beta", amount: 20 },
  { id: "3", name: "Gamma", amount: 30 },
];

/** Harness for the `range` filter variant (numeric column + min/max facets). */
function RangeHarness() {
  const columns: ColumnDef<AmountRow>[] = [
    { id: "name", accessorKey: "name", meta: { label: "Name" } },
    {
      id: "amount",
      accessorKey: "amount",
      filterFn: "inNumberRange",
      meta: {
        label: "Amount",
        variant: "range",
        rangeFormatter: (value: number) => `€${value}`,
      },
    },
  ];

  const table = useReactTable({
    data: AMOUNT_ROWS,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getFacetedMinMaxValues: getFacetedMinMaxValues(),
  });

  return (
    <div>
      <DataTableToolbar table={table} />
      <ul data-testid="rows">
        {table.getRowModel().rows.map((row) => (
          <li key={row.id}>{row.original.name}</li>
        ))}
      </ul>
    </div>
  );
}

describe("DataTableToolbar", () => {
  it("keeps the search field collapsed until the Search button is pressed", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    // Collapsed: the field is rendered but hidden from assistive tech.
    const searchButton = screen.getByRole("button", { name: "Search" });
    expect(searchButton).toHaveAttribute("aria-expanded", "false");

    await user.click(searchButton);

    expect(searchButton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByPlaceholderText("Search rows...")).toBeInTheDocument();
  });

  it("opens and focuses the collapsed search on master + /, with its chip while the master key is held", async () => {
    const uninstall = installKeyboardLayer({
      pages: () => [],
      navigate: () => {},
      currentPath: () => "/",
      previousPath: () => null,
      openPalette: () => {},
      paletteOpen: () => false,
    });
    try {
      render(<Harness />);
      const button = screen.getByRole("button", { name: "Search" });
      button.getClientRects = () => [{}] as unknown as DOMRectList;
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", code: "AltLeft", altKey: true }));
      });
      expect(within(button).getByText(/^(⌥|Alt\+)\/$/)).toBeInTheDocument();

      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", code: "Slash", altKey: true }));
      });
      expect(button).toHaveAttribute("aria-expanded", "true");
      await waitFor(() => expect(screen.getByPlaceholderText("Search rows...")).toHaveFocus());
    } finally {
      uninstall();
    }
  });

  it("filters rows through the expanded search field", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.type(screen.getByPlaceholderText("Search rows..."), "alp");

    expect(visibleNames()).toEqual(["Alpha"]);
  });

  it("stays expanded while it holds a query and collapses when cleared", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const searchButton = screen.getByRole("button", { name: "Search" });
    await user.click(searchButton);
    await user.type(screen.getByPlaceholderText("Search rows..."), "beta");

    // Toggling with a query present clears it and folds the field away.
    await user.click(searchButton);

    expect(searchButton).toHaveAttribute("aria-expanded", "false");
    expect(visibleNames()).toHaveLength(3);
  });

  it("makes the page inert while a filter dropdown is open (scroll freeze)", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    await screen.findByRole("dialog");

    // Radix modal hides everything outside the popover, which is what holds
    // the page still while values are being picked.
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("names a filter's list and group after the filter", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const popover = await screen.findByRole("dialog");
    expect(within(popover).getByRole("listbox", { name: "Status" })).toBeInTheDocument();
    expect(within(within(popover).getByRole("group", { name: "Status" })).getByRole("option", { name: /^Active/ })).toBeInTheDocument();
  });

  it("says which values are ticked, not which row the keys are on, and names a row by its label", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const popover = await screen.findByRole("dialog");
    const active = within(popover).getByRole("option", { name: "Active" });
    const inactive = within(popover).getByRole("option", { name: "Inactive" });
    // The first row is under the keys (cmdk's aria-selected) yet ticked off.
    expect(active).toHaveAttribute("aria-selected", "true");
    expect(active).toHaveAttribute("aria-checked", "false");
    // The count describes the row; it is not part of its name.
    expect(active).toHaveAccessibleDescription(/\d/);

    await user.click(active);
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(inactive).toHaveAttribute("aria-checked", "false");
    // The tick is only its look: no unnamed checkbox in the list.
    expect(within(popover).queryByRole("checkbox")).toBeNull();
  });

  it("matches faceted filter values exactly, never as substrings", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const popover = await screen.findByRole("dialog");
    await user.click(within(popover).getByText("Active"));
    await user.keyboard("{Escape}");

    // "active" must NOT also match "inactive" (the arrIncludesSome trap).
    expect(visibleNames()).toEqual(["Alpha", "Gamma"]);
  });

  it("filters by a \"\" option, the value a row with nothing in the column has", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        rows={[...ROWS, { id: "4", name: "Delta", status: "" }]}
        options={[...STATUS_OPTIONS, { value: "", label: "No status" }]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Status/ }));
    await user.click(within(await screen.findByRole("dialog")).getByText("No status"));
    await user.keyboard("{Escape}");

    expect(visibleNames()).toEqual(["Delta"]);
  });

  it("toggles a faceted value off on a second click (no stale selection)", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const popover = await screen.findByRole("dialog");

    // On: only actives remain.
    await user.click(within(popover).getByText("Active"));
    await user.keyboard("{Escape}");
    expect(visibleNames()).toEqual(["Alpha", "Gamma"]);

    // Off (same value again): the selection must clear, not re-add.
    // expanded:false picks the trigger over its now-present "Clear" reset.
    await user.click(
      screen.getByRole("button", { name: /Status/, expanded: false }),
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByText(
        "Active",
      ),
    );
    await user.keyboard("{Escape}");
    expect(visibleNames()).toHaveLength(3);
  });

  it("clears every column filter from the toolbar", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Status/ }));
    const popover = await screen.findByRole("dialog");
    await user.click(within(popover).getByText("Inactive"));
    await user.keyboard("{Escape}");
    expect(visibleNames()).toEqual(["Beta"]);

    await user.click(screen.getByRole("button", { name: "Clear all" }));

    expect(visibleNames()).toHaveLength(3);
  });

  it("omits the search button when no column declares a text filter", () => {
    render(<Harness withSearch={false} />);

    expect(
      screen.queryByRole("button", { name: "Search" }),
    ).not.toBeInTheDocument();
  });

  it("filters rows through a range-variant slider and clears back to full span", async () => {
    const user = userEvent.setup();
    render(<RangeHarness />);

    // Dashed filter button carries the column label.
    const trigger = screen.getByRole("button", { name: /Amount/ });
    await user.click(trigger);

    // Two thumbs over the faceted min/max bounds.
    const thumbs = screen.getAllByRole("slider");
    expect(thumbs).toHaveLength(2);
    expect(thumbs[0]).toHaveAttribute("aria-valuemin", "10");
    expect(thumbs[1]).toHaveAttribute("aria-valuemax", "30");

    // Narrow the max end: 30 → 29 excludes Gamma (amount 30).
    thumbs[1].focus();
    await user.keyboard("{ArrowLeft}");
    // The formatted range shows via the meta formatter (text query — the
    // modal popover marks the page behind it inert, so role queries can't
    // reach the row list until it closes).
    expect(screen.getAllByText("€10 — €29").length).toBeGreaterThan(0);

    await user.keyboard("{Escape}");
    expect(visibleNames()).toEqual(["Alpha", "Beta"]);

    // The trigger's X affordance clears the filter and restores every row.
    await user.click(screen.getByRole("button", { name: "Clear Amount" }));
    expect(visibleNames()).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("omits the filter control when no column declares options", () => {
    render(<Harness withFilter={false} />);

    expect(screen.queryByRole("button", { name: /Status/ })).not.toBeInTheDocument();
  });
});
