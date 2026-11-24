import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SearchField } from "@/components/ui/search-field";

describe("SearchField", () => {
  it("switches accessory state between shortcut and clear", () => {
    const { rerender } = render(<SearchField value="" onChange={() => {}} />);

    const input = screen.getByRole("searchbox");
    const root = input.closest(".korvin-search-field");

    expect(root).toHaveAttribute("data-accessory", "shortcut");
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    expect(screen.getByText("/")).toBeInTheDocument();

    rerender(<SearchField value="milk" onChange={() => {}} />);

    expect(root).toHaveAttribute("data-accessory", "clear");
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
    expect(screen.queryByText("/")).not.toBeInTheDocument();
  });

  it("keeps escape clear behavior intact", () => {
    const onClear = vi.fn();

    render(<SearchField value="milk" onChange={() => {}} onClear={onClear} />);

    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });

    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
