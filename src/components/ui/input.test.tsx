import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input, stepValue } from "@/components/ui/input";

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
  it.each([["0.25", 0.75], ["any", 0.6], ["0.001", 0.6]] as const)(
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

describe("stepValue", () => {
  it.each([
    ["1", 1, "0.001", "2"],
    ["3.56", 1, "0.01", "3.57"],
    ["3.59", 1, "0.001", "3.60"],
    ["3.60", 1, "0.001", "3.61"],
    ["2", -1, "any", "1"],
    ["", 1, "0.01", "1"],
    ["10", 1, "5", "15"],
    ["0.5", 1, "0.25", "0.75"],
  ] as const)("steps %s by %i with step %s to %s", (text, direction, step, expected) => {
    expect(stepValue(text, direction, step, "", "")).toBe(expected);
  });

  it("stays within min and max", () => {
    expect(stepValue("0", -1, "1", "0", "")).toBe("0");
    expect(stepValue("1.999", 1, "0.001", "", "2")).toBe("2.000");
  });
});

describe("number input keys", () => {
  it("steps by the value's last digit on the arrow keys", () => {
    render(<Quantity step="0.001" />);
    const input = screen.getByRole("spinbutton", { name: "Quantity" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue(0.6);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveValue(0.5);
  });
});
