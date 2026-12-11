import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import type { InventoryStockMovement } from "@/lib/inventory-storage";

const useRpcQueryMock = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

import StockMovementsTable from "@/components/inventory/StockMovementsTable";

const MOVEMENT_FIXTURES: InventoryStockMovement[] = [
  {
    id: "MOV-AAAABBBB",
    movementType: "in",
    quantity: 12,
    stockBefore: 0,
    stockAfter: 12,
    batchNumber: "LOT-101",
    notes: "Batch received from Athens supplier.",
    createdAt: "2026-03-01T10:30:00.000Z",
  },
];

describe("StockMovementsTable", () => {
  beforeEach(() => {
    setLanguage("en");
    useRpcQueryMock.mockReset();
    useRpcQueryMock.mockReturnValue({
      data: MOVEMENT_FIXTURES,
      isPending: false,
      error: null,
    });
  });

  it("shows a movement's note in its own column, with no control to reveal it", async () => {
    render(<StockMovementsTable />);

    expect(
      await screen.findByText("Batch received from Athens supplier."),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Notes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the batch identifier and the note on the same single-line row", async () => {
    render(<StockMovementsTable />);

    const batch = await screen.findByText("LOT-101");
    expect(batch.closest("tr")).toHaveTextContent("Batch received from Athens supplier.");
  });

  it("names the item each movement moved when it is given the items", async () => {
    render(<StockMovementsTable itemNames={new Map([[MOVEMENT_FIXTURES[0].itemId ?? "", "Olive Oil"]])} />);

    expect(await screen.findByRole("columnheader", { name: "Item" })).toBeInTheDocument();
    expect(screen.getByText("LOT-101").closest("tr")).toHaveTextContent("Olive Oil");
  });

  it("signs a movement by where the stock went, not by how the quantity was stored", async () => {
    useRpcQueryMock.mockReturnValue({
      data: [{ id: "MOV-OUT00001", movementType: "out", quantity: 1, stockBefore: 29, stockAfter: 28 }],
      isPending: false,
      error: null,
    });
    render(<StockMovementsTable />);

    expect(await screen.findByRole("cell", { name: "-1" })).toBeInTheDocument();
  });
});
