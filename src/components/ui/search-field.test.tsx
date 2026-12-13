import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SearchField } from "@/components/ui/search-field";

describe("SearchField", () => {
  it("shows the / shortcut while empty and a clear button once it holds a query", () => {
    const { rerender } = render(<SearchField value="" onChange={() => {}} />);

    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    expect(screen.getByText("/")).toBeInTheDocument();

    rerender(<SearchField value="milk" onChange={() => {}} />);

    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    expect(screen.queryByText("/")).not.toBeInTheDocument();
  });

  it("clears on Escape", () => {
    const onClear = vi.fn();

    render(<SearchField value="milk" onChange={() => {}} onClear={onClear} />);

    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });

    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
