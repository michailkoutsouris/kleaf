import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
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
    createdAt: "2026-03-01T10:30:00.000Z",
  },
] as InventoryStockMovement[];

/** The local service's latest stock movements. */
const serve = (movements: unknown[] = MOVEMENT_FIXTURES) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("inventory.listStockMovements") ? movements : [])));

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

afterEach(() => queryClient.clear());

describe("StockMovementsTable", () => {
  it("shows a movement's note in its own column, with no control to reveal it", async () => {
    serve();
    render(<StockMovementsTable />, { wrapper });

    expect(await screen.findByText("Batch received from Athens supplier.")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Notes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /notes/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the batch identifier and the note on the same single-line row", async () => {
    serve();
    render(<StockMovementsTable />, { wrapper });

    expect(await screen.findByRole("row", { name: /LOT-101/ })).toHaveTextContent("Batch received from Athens supplier.");
  });

  it("names the item each movement moved when it is given the items", async () => {
    serve();
    render(<StockMovementsTable itemNames={new Map([["ITM-OIL00001", "Olive Oil"]])} />, { wrapper });

    expect(await screen.findByRole("row", { name: /LOT-101/ })).toHaveTextContent("Olive Oil");
    expect(screen.getByRole("columnheader", { name: "Item" })).toBeInTheDocument();
  });

  it("signs a movement by where the stock went, not by how the quantity was stored", async () => {
    serve([{ id: "MOV-OUT00001", movementType: "out", quantity: 1, stockBefore: 29, stockAfter: 28 }]);
    render(<StockMovementsTable />, { wrapper });

    expect(await screen.findByRole("cell", { name: "-1" })).toBeInTheDocument();
  });
});
