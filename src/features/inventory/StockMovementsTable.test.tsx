import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import type { InventoryStockMovement } from "./inventory-storage";
import StockMovementsTable from "./StockMovementsTable";

const MOVEMENT_FIXTURES = [
  {
    id: "MOV-AAAABBBB",
    itemId: "ITM-OIL00001",
    movementType: "in",
    quantity: 12,
    stockBefore: 0,
    stockAfter: 12,
    batchNumber: "LOT-101",
    notes: "Batch received from Athens supplier.",
    createdAt: Date.parse("2026-03-01T10:30:00.000Z"),
  },
] as InventoryStockMovement[];

/** The local service's latest stock movements. */
const serve = (movements: InventoryStockMovement[] = MOVEMENT_FIXTURES) => serveRpc({ "inventory.listStockMovements": movements });

describe("StockMovementsTable", () => {
  it("shows what each delivery cost, and nothing where the cost is not known", async () => {
    serve([
      { ...MOVEMENT_FIXTURES[0]!, unitCost: 5.5, costBasis: "net" },
      { ...MOVEMENT_FIXTURES[0]!, id: "MOV-CCCCDDDD", unitCost: 0 },
      { ...MOVEMENT_FIXTURES[0]!, id: "MOV-EEEEFFFF", unitCost: 0.0075, costBasis: "net" },
    ]);
    renderInApp(<StockMovementsTable />, { business: { currency: "EUR" } });

    expect(await screen.findByText(/5[.,]50/)).toBeInTheDocument();
    expect(screen.getByText(/0[.,]0075/)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Unit cost" })).toBeInTheDocument();
    expect(screen.queryByText(/0[.,]00(?!\d)/)).not.toBeInTheDocument();
  });

  it("shows a movement's note in its own column, with no control to reveal it", async () => {
    serve();
    renderInApp(<StockMovementsTable />);

    expect(await screen.findByText("Batch received from Athens supplier.")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Notes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the batch identifier and the note on the same single-line row", async () => {
    serve();
    renderInApp(<StockMovementsTable />);

    expect(await screen.findByRole("row", { name: /LOT-101/ })).toHaveTextContent("Batch received from Athens supplier.");
  });

  it("names the item each movement moved when it is given the items", async () => {
    serve();
    renderInApp(<StockMovementsTable itemNames={new Map([["ITM-OIL00001", "Olive Oil"]])} />);

    expect(await screen.findByRole("row", { name: /LOT-101/ })).toHaveTextContent("Olive Oil");
    expect(screen.getByRole("columnheader", { name: "Item" })).toBeInTheDocument();
  });

  it("signs a movement by where the stock went, not by how the quantity was stored", async () => {
    serve([{ id: "MOV-OUT00001", movementType: "out", quantity: 1, stockBefore: 29, stockAfter: 28 } as InventoryStockMovement]);
    renderInApp(<StockMovementsTable />);

    expect(await screen.findByRole("cell", { name: "-1" })).toBeInTheDocument();
  });
});
