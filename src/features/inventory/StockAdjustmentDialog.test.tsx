import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { serveRpc } from "@/test/service";

import StockAdjustmentDialog from "./StockAdjustmentDialog";
import type { InventoryItem } from "./inventory-storage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
const { toast } = await import("@/lib/toast");

const item = {
  id: "ITM-1",
  name: "Brake pads",
  sku: "BP-1",
  unit: "pcs",
  currentStock: 3,
  version: 4,
  allowNegativeStock: false,
} as InventoryItem;

// The local service: a movement save echoes what it was sent.
let service: ReturnType<typeof serveRpc>;
const sent = () => service.sent("inventory.createStockMovement");

beforeEach(() => {
  vi.mocked(toast).mockClear();
  service = serveRpc({
    "inventory.createStockMovement": (args) => args as never,
    "inventory.reconcileStockCount": () => ({ stockCount: { id: "STC-1" }, inventoryItems: [{ currentStock: 8 }] }) as never,
  });
});

const open = () => render(<StockAdjustmentDialog open onClose={vi.fn()} item={item} />);

describe("StockAdjustmentDialog", () => {
  it("says a quantity the schema refuses under the field, and saves nothing", async () => {
    open();
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));

    expect(await screen.findByText("Please enter a valid quantity")).toBeInTheDocument();
    expect(service.fetch).not.toHaveBeenCalled();
  });

  it("refuses a removal past the stock it has once, before anything is sent", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "5" } });

    expect(screen.getByText("This adjustment would result in negative stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust stock" })).toBeDisabled();
  });

  it("sends a removal as an adjustment of minus the quantity", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));

    await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ itemId: "ITM-1", movementType: "adjustment", quantity: -2 })]));
  });

  it("sends 'Set to' as a count on the opened version and says the stock the service returns", async () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Set to" }));
    fireEvent.change(screen.getByLabelText(/^New stock level/), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));

    await waitFor(() =>
      expect(service.sent("inventory.reconcileStockCount")).toEqual([
        expect.objectContaining({ items: [expect.objectContaining({ itemId: "ITM-1", expectedVersion: 4, countedQuantity: 8 })] }),
      ]),
    );
    expect(sent()).toEqual([]);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Stock adjusted. New stock: 8 Pieces" }));
  });

  it("keeps 'Set to' for a serial item as a movement naming the serials", async () => {
    render(<StockAdjustmentDialog open onClose={vi.fn()} item={{ ...item, trackingMode: "serial" }} />);
    fireEvent.click(screen.getByRole("radio", { name: "Set to" }));
    fireEvent.change(screen.getByLabelText(/^New stock level/), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(/^Serial numbers/), { target: { value: "SN-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));

    await waitFor(() =>
      expect(sent()).toEqual([expect.objectContaining({ movementType: "adjustment", quantity: 1, serials: ["SN-9"] })]),
    );
    expect(service.sent("inventory.reconcileStockCount")).toEqual([]);
  });

  // Regression: it sent a movement of 0, which the service refuses.
  it("changes nothing for a tracked item set to the stock it has, and refuses units named for it", async () => {
    render(<StockAdjustmentDialog open onClose={vi.fn()} item={{ ...item, trackingMode: "serial" }} />);
    fireEvent.click(screen.getByRole("radio", { name: "Set to" }));
    fireEvent.change(screen.getByLabelText(/^New stock level/), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/^Serial numbers/), { target: { value: "SN-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    expect(await screen.findByText("Give 0 serial numbers (1 given)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Serial numbers/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Stock adjusted. New stock: 3 Pieces" })));
    expect(service.fetch).not.toHaveBeenCalled();
  });
});
