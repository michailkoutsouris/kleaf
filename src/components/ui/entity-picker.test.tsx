import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { EntityPicker } from "@/components/ui/entity-picker";

const OPTIONS = [
  { value: "CUS-1", label: "Pappa Ltd", description: "Maria Pappa · +30 210 000 0000" },
  { value: "CUS-2", label: "Nikos Ioannou" },
];

describe("EntityPicker", () => {
  it("names its list after the field and each row by its label, the description describing it", async () => {
    const user = userEvent.setup();
    render(<EntityPicker id="customer" label="Customer" options={OPTIONS} onChange={vi.fn()} />);

    await user.click(screen.getByRole("combobox", { name: "Customer" }));
    expect(screen.getByRole("listbox", { name: "Customer" })).toBeInTheDocument();
    const row = screen.getByRole("option", { name: "Pappa Ltd" });
    expect(row).toHaveAccessibleDescription("Maria Pappa · +30 210 000 0000");
    expect(screen.getByRole("option", { name: "Nikos Ioannou" })).not.toHaveAttribute("aria-describedby");
    // A one-value picker has no ticks to report.
    expect(row).not.toHaveAttribute("aria-checked");
  });
});
