import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CheckboxRow, InsetList, toggleId } from "@/components/ui/list";

describe("toggleId", () => {
  it("adds an id once and takes it out", () => {
    expect(toggleId(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "b", true)).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "a", false)).toEqual(["b"]);
  });
});

describe("CheckboxRow", () => {
  it("toggles from a click anywhere on its text and reports a boolean", () => {
    const onCheckedChange = vi.fn();
    render(
      <InsetList>
        <CheckboxRow row checked={false} onCheckedChange={onCheckedChange}>
          Monthly report
        </CheckboxRow>
      </InsetList>,
    );
    fireEvent.click(screen.getByText("Monthly report"));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("checkbox", { name: "Monthly report" })).toBeInTheDocument();
  });
});
