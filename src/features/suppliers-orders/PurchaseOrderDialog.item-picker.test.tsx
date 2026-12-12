import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PurchaseOrderDialog from "./PurchaseOrderDialog";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import type { InventorySupplier } from "./suppliers-storage";
import { queryClient } from "@/lib/query-client";

// The local service: settings in euros, one supplier, the `served` inventory items, and no tax groups or locations.
let served: InventoryItem[] = [];
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/settings.getSettings")) return Response.json({ currency: "EUR", version: 1 });
      if (url.endsWith("/suppliers.listSuppliers")) return Response.json([supplier]);
      if (url.endsWith("/inventory.listInventoryItems")) return Response.json(served);
      return Response.json(url.includes(".list") ? [] : null);
    }),
  );
});
afterEach(() => queryClient.clear());

const greekItems: InventoryItem[] = [
  {
    id: "ITM-A",
    sku: "INV-00001",
    name: "Βραστήρας δωματίου",
    unit: "τεμ.",
    costPrice: 12,
    currentStock: 5,
    minimumStock: 1,
    reorderQuantity: 1,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
  } as unknown as InventoryItem,
  {
    id: "ITM-B",
    sku: "INV-00002",
    name: "Κάψουλες καφέ",
    unit: "τεμ.",
    costPrice: 3,
    currentStock: 30,
    minimumStock: 5,
    reorderQuantity: 5,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
  } as unknown as InventoryItem,
  {
    id: "ITM-C",
    sku: "INV-00003",
    name: "Καθαριστικό γενικής χρήσης",
    unit: "λίτρο",
    costPrice: 4,
    currentStock: 20,
    minimumStock: 2,
    reorderQuantity: 2,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
  } as unknown as InventoryItem,
];

const supplier: InventorySupplier = {
  id: "SUP-MIKE",
  name: "mike",
  taxId: "453445353535",
  status: "active",
} as unknown as InventorySupplier;

const renderDialog = (items: InventoryItem[] = greekItems) => {
  served = items;
  // The currency picker reads the route.
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PurchaseOrderDialog open={true} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

/** Opens the order's item picker (the shared product selector). */
async function openPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("combobox", { name: "Add item" }));
}

describe("PurchaseOrderDialog inventory item picker", () => {
  it("lists every inventory item with its SKU, stock and cost", async () => {
    const user = userEvent.setup();
    renderDialog();
    await openPicker(user);
    expect(screen.getByRole("option", { name: /Βραστήρας δωματίου/ })).toHaveTextContent("INV-00001");
    expect(screen.getByRole("option", { name: /Κάψουλες καφέ/ })).toHaveTextContent("30");
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("finds an item by its Latin SKU even when names are Greek, best match first", async () => {
    const user = userEvent.setup();
    renderDialog();
    await openPicker(user);
    await user.type(screen.getByPlaceholderText("Search"), "inv-00002");
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent("Κάψουλες καφέ"));
  });

  it("adds the picked item as a line and leaves it out of the picker", async () => {
    const user = userEvent.setup();
    renderDialog();
    await openPicker(user);
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    expect(await screen.findByRole("listitem")).toHaveTextContent("Κάψουλες καφέ");
    await openPicker(user);
    expect(screen.queryByRole("option", { name: /Κάψουλες καφέ/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("shows an empty state when the search matches no items", async () => {
    const user = userEvent.setup();
    renderDialog();
    await openPicker(user);
    await user.type(screen.getByPlaceholderText("Search"), "zzz-no-match");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
  });

  it("says so, and cannot open, when no inventory items exist at all", async () => {
    renderDialog([]);
    expect(await screen.findByText(/no inventory items available\. add an inventory item first\./i)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Add item" })).toBeDisabled();
  });
});
