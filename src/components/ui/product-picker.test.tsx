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

  it("keeps an inactive item a line already has, marked inactive", async () => {
    const names = await options("PSV-2");
    expect(names).toHaveLength(2);
    expect(screen.getByRole("option", { name: "Old service" })).toHaveAccessibleDescription("Inactive");
  });
});
