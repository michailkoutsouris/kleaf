import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import PurchaseOrderDialog from "./PurchaseOrderDialog";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

// The local service: one supplier, the `served` inventory items, and no tax groups or locations.
let served: InventoryItem[] = [];
beforeEach(() => {
  serveRpc({
    "suppliers.listSuppliers": () => [supplier, otherSupplier],
    "inventory.listInventoryItems": () => served,
    // Each supplier charges their own price for the capsules, whose usual cost is 3.
    "inventory.listSupplierPrices": ({ supplierId }: { supplierId: string }) => [{ itemId: "ITM-B", costPrice: supplierId === supplier.id ? 2.5 : 2.8 }],
  });
});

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

const otherSupplier = { ...supplier, id: "SUP-OTHER", name: "Ionian Parts" };

const renderDialog = (items: InventoryItem[] = greekItems) => {
  served = items;
  // The currency picker reads the route.
  return renderInApp(
    <MemoryRouter>
      <PurchaseOrderDialog open={true} onClose={() => {}} />
    </MemoryRouter>,
    { business: { currency: "EUR" } },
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

  it("offers no inactive item for a new line", async () => {
    const user = userEvent.setup();
    renderDialog(greekItems.map((item, index) => (index === 0 ? ({ ...item, status: "inactive" } as InventoryItem) : item)));
    await openPicker(user);
    expect(screen.queryByRole("option", { name: /Βραστήρας δωματίου/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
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

  it("starts a line at the chosen supplier's own price, follows a change of supplier, and keeps a price that was typed", async () => {
    const user = userEvent.setup();
    renderDialog();
    const choose = async (name: string) => {
      await user.click(await screen.findByRole("combobox", { name: /Supplier/ }));
      await user.click(await screen.findByRole("option", { name: new RegExp(name) }));
    };
    await openPicker(user);
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    const price = () => screen.getByLabelText(/Unit cost/);
    expect(price()).toHaveDisplayValue("3");
    await choose("mike");
    await waitFor(() => expect(price()).toHaveDisplayValue("2.5"));
    await choose("Ionian Parts");
    await waitFor(() => expect(price()).toHaveDisplayValue("2.8"));
    await user.clear(price());
    await user.type(price(), "2.6");
    await choose("mike");
    expect(price()).toHaveDisplayValue("2.6");
  });

  it("offers no price of the business's currency in an order in another one", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(await screen.findByRole("combobox", { name: /Currency/ }));
    await user.click(await screen.findByRole("option", { name: /USD/ }));
    await openPicker(user);
    expect(screen.getByRole("option", { name: /Κάψουλες καφέ/ })).not.toHaveTextContent("$");
    await user.click(screen.getByRole("option", { name: /Κάψουλες καφέ/ }));
    expect(screen.getByLabelText(/Unit cost/)).toHaveDisplayValue("");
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
