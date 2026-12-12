import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { serveRpc } from "@/test/service";

import StockAdjustmentDialog from "./StockAdjustmentDialog";
import type { InventoryItem } from "./inventory-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const item = {
  id: "ITM-1",
  name: "Brake pads",
  sku: "BP-1",
  unit: "pcs",
  currentStock: 3,
  allowNegativeStock: false,
} as InventoryItem;

// The local service: a movement save echoes what it was sent.
let service: ReturnType<typeof serveRpc>;
const sent = () => service.sent("inventory.createStockMovement");

beforeEach(() => {
  service = serveRpc({ "inventory.createStockMovement": (args) => args as never });
});

const open = () => render(<StockAdjustmentDialog open onClose={vi.fn()} item={item} />);

describe("StockAdjustmentDialog", () => {
  it("says a quantity the schema refuses under the field, and saves nothing", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust Stock" }));

    expect(await screen.findByText("Please enter a valid quantity")).toBeInTheDocument();
    expect(service.fetch).not.toHaveBeenCalled();
  });

  it("refuses a removal past the stock it has once, before anything is sent", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "5" } });

    expect(screen.getByText("This adjustment would result in negative stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust Stock" })).toBeDisabled();
  });

  it("sends a removal as an adjustment of minus the quantity", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust Stock" }));

    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ itemId: "ITM-1", movementType: "adjustment", quantity: -2 })]));
  });
});
