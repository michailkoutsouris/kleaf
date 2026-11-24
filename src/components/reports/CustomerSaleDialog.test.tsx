import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import CustomerSaleDialog from "@/components/reports/CustomerSaleDialog";

const {
  toast,
  getCustomers,
  getCatalogItems,
  saveCustomerSale,
  updateCustomerSale,
} = vi.hoisted(() => ({
  toast: vi.fn(),
  getCustomers: vi.fn(),
  getCatalogItems: vi.fn(),
  saveCustomerSale: vi.fn(),
  updateCustomerSale: vi.fn(),
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast,
  }),
}));

vi.mock("@/lib/storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage");
  return {
    ...actual,
    getCustomers,
    getCatalogItems,
    saveCustomerSale,
    updateCustomerSale,
  };
});

describe("CustomerSaleDialog", () => {
  it("surfaces backend stock shortage messages on save", async () => {
    getCustomers.mockResolvedValue([]);
    getCatalogItems.mockResolvedValue([
      {
        id: "PSV-AAAA1111",
        templateId: "TPL-AAAA1111",
        customName: "Olive Oil",
        defaultPrice: 16,
        vatRate: 24,
        itemType: "product",
        unitLabel: "pcs",
        isActive: true,
        categoryCode: "5610",
        categoryLabel: "Restaurant services",
        templateName: "Stocked Item",
        managedFromInventory: true,
        linkedInventoryItemId: "ITM-AAAA1111",
        linkedInventoryItemName: "Olive Oil",
        isMadeInHouse: false,
        supplierCount: 1,
        compositionType: "none",
        componentCount: 0,
      },
    ]);
    saveCustomerSale.mockRejectedValue(
      new Error("Insufficient stock for sale: Olive Oil: 0.000 available, 1.000 required"),
    );

    render(
      <CustomerSaleDialog
        open
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /add sale/i })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText("Olive Oil")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /add sale/i }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description:
            "Insufficient stock for sale: Olive Oil: 0.000 available, 1.000 required",
          variant: "destructive",
        }),
      );
    });
  });
});
