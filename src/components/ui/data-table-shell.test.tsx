import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTableShell } from "@/components/ui/data-table-shell";

describe("DataTableShell", () => {
  it("does not add an extra bordered wrapper by default", () => {
    const { container } = render(
      <DataTableShell>
        <div data-testid="table-child">table content</div>
      </DataTableShell>,
    );

    const shell = container.firstElementChild as HTMLElement;
    const child = screen.getByTestId("table-child");

    expect(child.parentElement).toBe(shell);
  });

  it("still supports the legacy wrapper when wrapContent is enabled", () => {
    const { container } = render(
      <DataTableShell wrapContent>
        <div data-testid="table-child">table content</div>
      </DataTableShell>,
    );

    const shell = container.firstElementChild as HTMLElement;
    const wrapper = screen.getByTestId("table-child").parentElement as HTMLElement;

    expect(wrapper).not.toBe(shell);
    expect(wrapper).toHaveClass("rounded-lg");
    expect(wrapper).toHaveClass("border");
    expect(wrapper).toHaveClass("bg-card");
    expect(wrapper.parentElement).toBe(shell);
  });
});
