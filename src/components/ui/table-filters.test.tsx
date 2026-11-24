import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  TableFilters,
  type FilterSection,
  type FilterValues,
} from "@/components/ui/table-filters";

const sections: FilterSection[] = [
  {
    key: "status",
    title: "Status",
    options: [
      { value: "active", label: "Active" },
      { value: "inactive", label: "Inactive" },
    ],
  },
  {
    key: "type",
    title: "Type",
    options: [
      { value: "product", label: "Product" },
      { value: "service", label: "Service" },
    ],
  },
];

const Harness = ({
  initialValue,
}: {
  initialValue: FilterValues;
}) => {
  const [value, setValue] = useState<FilterValues>(initialValue);

  return (
    <>
      <TableFilters sections={sections} value={value} onChange={setValue} />
      <output data-testid="filters-value">{JSON.stringify(value)}</output>
    </>
  );
};

describe("TableFilters", () => {
  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.style.touchAction = "";
  });

  it("counts selected filters across sections", async () => {
    const user = userEvent.setup();

    render(
      <Harness
        initialValue={{
          status: ["active"],
          type: ["product"],
        }}
      />,
    );

    expect(screen.getByRole("button", { name: /filters/i })).toHaveTextContent(
      "2",
    );

    await user.click(screen.getByRole("button", { name: /filters/i }));
    expect(screen.getAllByText("(1)")).toHaveLength(2);
  });

  it("toggles options and updates selected values", async () => {
    const user = userEvent.setup();

    render(<Harness initialValue={{ status: [], type: [] }} />);

    await user.click(screen.getByRole("button", { name: /filters/i }));
    await user.click(screen.getByText("Active"));

    expect(screen.getByTestId("filters-value")).toHaveTextContent(
      JSON.stringify({ status: ["active"], type: [] }),
    );
  });

  it("clears only one section when section clear is clicked", async () => {
    const user = userEvent.setup();

    render(
      <Harness
        initialValue={{
          status: ["active"],
          type: ["product"],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /filters/i }));
    const clearButtons = screen.getAllByRole("button", { name: "Clear" });
    await user.click(clearButtons[0]);

    expect(screen.getByTestId("filters-value")).toHaveTextContent(
      JSON.stringify({ status: [], type: ["product"] }),
    );
  });

  it("clears all sections from popover header", async () => {
    const user = userEvent.setup();

    render(
      <Harness
        initialValue={{
          status: ["active"],
          type: ["product", "service"],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /filters/i }));
    await user.click(screen.getByRole("button", { name: "Clear all" }));

    expect(screen.getByTestId("filters-value")).toHaveTextContent(
      JSON.stringify({ status: [], type: [] }),
    );
  });

  it("does not mutate document overflow while the filter popover is open", async () => {
    const user = userEvent.setup();

    render(<Harness initialValue={{ status: [], type: [] }} />);

    const trigger = screen.getByRole("button", { name: /filters/i });

    await user.click(trigger);

    expect(document.documentElement.style.overflow || "").toBe("");
    expect(document.body.style.overflow || "").toBe("");
    expect(document.body.style.touchAction || "").toBe("");

    await user.keyboard("{Escape}");

    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
    expect(document.body.style.touchAction || "").toBe("");
  });
});
