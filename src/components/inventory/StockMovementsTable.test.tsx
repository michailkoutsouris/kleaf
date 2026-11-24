import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import type { InventoryStockMovement } from "@/lib/storage";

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

  it("shows movement notes inline in the batch row entry without a reveal control", async () => {
    render(<StockMovementsTable />);

    expect(
      await screen.findByText("Batch received from Athens supplier."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Notes"),
    ).not.toBeInTheDocument();
  });

  it("keeps showing the batch identifier above the note text when both exist", async () => {
    render(<StockMovementsTable />);

    expect(await screen.findByText("LOT-101")).toBeInTheDocument();
    expect(
      screen.getByText("Batch received from Athens supplier."),
    ).toBeInTheDocument();
  });
});
