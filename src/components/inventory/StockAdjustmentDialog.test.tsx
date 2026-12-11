import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import StockAdjustmentDialog from "@/components/inventory/StockAdjustmentDialog";
import type { InventoryItem } from "@/lib/inventory-storage";

const { createStockMovement } = vi.hoisted(() => ({ createStockMovement: vi.fn() }));

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/inventory-storage", () => ({ createStockMovement }));

const item = {
  id: "ITM-1",
  name: "Brake pads",
  sku: "BP-1",
  unit: "pcs",
  currentStock: 3,
  allowNegativeStock: false,
} as InventoryItem;

const open = () => render(<StockAdjustmentDialog open onClose={vi.fn()} item={item} />);

describe("StockAdjustmentDialog", () => {
  it("says a quantity the schema refuses under the field, and saves nothing", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust Stock" }));

    expect(await screen.findByText("Please enter a valid quantity")).toBeInTheDocument();
    expect(createStockMovement).not.toHaveBeenCalled();
  });

  it("refuses a removal past the stock it has once, before anything is sent", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "5" } });

    expect(screen.getByText("This adjustment would result in negative stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust Stock" })).toBeDisabled();
  });

  it("sends a removal as an adjustment of minus the quantity", async () => {
    createStockMovement.mockResolvedValue(undefined);
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust Stock" }));

    await waitFor(() =>
      expect(createStockMovement).toHaveBeenCalledWith("ITM-1", expect.objectContaining({ movementType: "adjustment", quantity: -2 })),
    );
  });
});
