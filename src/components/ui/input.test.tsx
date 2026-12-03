import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input } from "@/components/ui/input";

function Quantity({ step }: { step: string }) {
  const [value, setValue] = useState("0.5");
  return (
    <Input
      aria-label="Quantity"
      type="number"
      min={0}
      max={2}
      step={step}
      value={value}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

describe("number input steppers", () => {
  it.each([["0.25", 0.75], ["any", 1.5]] as const)(
    "updates a controlled input with step %s",
    (step, expected) => {
      render(<Quantity step={step} />);
      const input = screen.getByRole("spinbutton", { name: "Quantity" });
      fireEvent.click(screen.getByRole("button", { name: "Increase value" }));
      expect(input).toHaveValue(expected);
      expect(input).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: "Decrease value" }));
      expect(input).toHaveValue(0.5);
    },
  );

  it("stays within bounds and disables steppers for read-only values", () => {
    const { rerender } = render(<Input type="number" defaultValue={2} max={2} />);
    const increase = screen.getByRole("button", { name: "Increase value" });
    fireEvent.click(increase);
    expect(screen.getByRole("spinbutton")).toHaveValue(2);

    rerender(<Input type="number" defaultValue={2} max={2} readOnly />);
    expect(increase).toBeDisabled();
    expect(screen.getByRole("button", { name: "Decrease value" })).toBeDisabled();
  });
});
