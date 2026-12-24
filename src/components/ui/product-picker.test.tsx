import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ProductPicker } from "@/components/ui/product-picker";

const ITEMS = [
  { id: "PSV-1", name: "Oil change" },
  { id: "PSV-2", name: "Old service", inactive: true },
];

const options = async (value?: string) => {
  render(<ProductPicker id="item" label="Item" items={ITEMS} value={value} onChange={vi.fn()} />);
  await userEvent.setup().click(screen.getByRole("combobox", { name: "Item" }));
  return screen.getAllByRole("option").map((option) => option.textContent);
};

describe("ProductPicker", () => {
  it("never offers an inactive item for a new pick", async () => {
    expect(await options()).toEqual(["Oil change"]);
  });

  it("finds an item by its barcode, also as a scanner that adds a 0 reads it", async () => {
    render(<ProductPicker id="item" label="Item" items={[...ITEMS, { id: "PSV-3", name: "Bolt", barcode: "5201234567890" }]} onChange={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Item" }));
    for (const code of ["5201234567890", "05201234567890"]) {
      await user.clear(screen.getByPlaceholderText("Search"));
      await user.type(screen.getByPlaceholderText("Search"), code);
      expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Bolt"]);
    }
  });

  it("keeps an inactive item a line already has, marked inactive", async () => {
    const names = await options("PSV-2");
    expect(names).toHaveLength(2);
    expect(screen.getByRole("option", { name: "Old service" })).toHaveAccessibleDescription("Inactive");
  });
});
