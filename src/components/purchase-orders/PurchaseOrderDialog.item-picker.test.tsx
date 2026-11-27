import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import PurchaseOrderDialog from "@/components/purchase-orders/PurchaseOrderDialog";
import type { InventoryItem, InventorySupplier } from "@/lib/storage";

const { toast } = vi.hoisted(() => ({
  toast: vi.fn(),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({ currencyCode: "EUR" }),
}));

// LocationSelect reads via useRpcQuery (needs Auth + QueryClient providers this
// focused unit test doesn't wrap); stub it out.
vi.mock("@/components/locations/LocationSelect", () => ({
  LocationSelect: () => <div data-testid="location-select" />,
}));

// The business file's tax groups come over RPC; this picker test runs with none loaded.
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined }) }));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>(
    "@/lib/storage",
  );
  return {
    ...actual,
    getPurchaseOrderById: vi.fn().mockResolvedValue(null),
    savePurchaseOrder: vi.fn().mockResolvedValue({ id: "POR-NEW" }),
    updatePurchaseOrder: vi.fn().mockResolvedValue({ id: "POR-NEW" }),
  };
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
    reorderPoint: 1,
    reorderQuantity: 1,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
    isSellable: false,
  } as unknown as InventoryItem,
  {
    id: "ITM-B",
    sku: "INV-00002",
    name: "Κάψουλες καφέ",
    unit: "τεμ.",
    costPrice: 3,
    currentStock: 30,
    minimumStock: 5,
    reorderPoint: 5,
    reorderQuantity: 5,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
    isSellable: false,
  } as unknown as InventoryItem,
  {
    id: "ITM-C",
    sku: "INV-00003",
    name: "Καθαριστικό γενικής χρήσης",
    unit: "λίτρο",
    costPrice: 4,
    currentStock: 20,
    minimumStock: 2,
    reorderPoint: 2,
    reorderQuantity: 2,
    status: "active",
    trackStock: true,
    allowNegativeStock: false,
    createdAt: "2026-05-01T00:00:00.000Z",
    updatedAt: "2026-05-01T00:00:00.000Z",
    lowStock: false,
    isSellable: false,
  } as unknown as InventoryItem,
];

const supplier: InventorySupplier = {
  id: "SUP-MIKE",
  name: "mike",
  taxId: "453445353535",
  status: "active",
} as unknown as InventorySupplier;

const renderDialog = (items: InventoryItem[] = greekItems) =>
  render(
    <PurchaseOrderDialog
      open={true}
      onClose={() => {}}
      suppliers={[supplier]}
      inventoryItems={items}
      onUpdate={() => {}}
    />,
  );

describe("PurchaseOrderDialog inventory item picker", () => {
  it("renders a browse list of available items when the search field is empty", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /items/i }));
    await waitFor(() => {
      expect(screen.getByText("Βραστήρας δωματίου")).toBeInTheDocument();
      expect(screen.getByText("Κάψουλες καφέ")).toBeInTheDocument();
      expect(screen.getByText("Καθαριστικό γενικής χρήσης")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/browse inventory items, or type to filter/i),
    ).toBeInTheDocument();
  });

  it("filters by SKU (Latin) substring even when item names are Greek", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /items/i }));
    const searchInput = screen.getByPlaceholderText(/search inventory items/i);
    await user.type(searchInput, "inv-00002");
    await waitFor(() => {
      expect(screen.getByText("Κάψουλες καφέ")).toBeInTheDocument();
      expect(screen.queryByText("Βραστήρας δωματίου")).not.toBeInTheDocument();
      expect(
        screen.queryByText("Καθαριστικό γενικής χρήσης"),
      ).not.toBeInTheDocument();
    });
  });

  it("filters by Greek name substring", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /items/i }));
    const searchInput = screen.getByPlaceholderText(/search inventory items/i);
    await user.type(searchInput, "βραστ");
    await waitFor(() => {
      expect(screen.getByText("Βραστήρας δωματίου")).toBeInTheDocument();
      expect(screen.queryByText("Κάψουλες καφέ")).not.toBeInTheDocument();
    });
  });

  it("shows an empty state when the search query matches no items (the prior live blocker)", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /items/i }));
    const searchInput = screen.getByPlaceholderText(/search inventory items/i);
    // Latin 'a' has no matches against the Greek itemName.toLowerCase() / Latin SKUs
    // that contain no 'a' (INV-00001/INV-00002/INV-00003). This was the literal
    // root cause of the 2026-05-14 live PO validation block.
    await user.type(searchInput, "a");
    await waitFor(() => {
      expect(
        screen.getByText(/no inventory items found matching your search/i),
      ).toBeInTheDocument();
    });
    // Existing rows must not leak through when the filter matches nothing
    expect(screen.queryByText("Βραστήρας δωματίου")).not.toBeInTheDocument();
  });

  it("shows a dedicated empty state when no inventory items are available at all", async () => {
    const user = userEvent.setup();
    renderDialog([]);
    await user.click(screen.getByRole("tab", { name: /items/i }));
    await waitFor(() => {
      expect(
        screen.getByText(
          /no inventory items available\. add an inventory item first\./i,
        ),
      ).toBeInTheDocument();
    });
  });
});
