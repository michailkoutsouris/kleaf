import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import type { ProductServiceTemplate, StoreCatalogItem } from "@/lib/storage";

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

vi.mock("@/components/catalog/ProductComponentsManager", () => ({
  default: () => <div data-testid="product-components-manager" />,
}));

vi.mock("@/components/catalog/ProductSuppliersManager", () => ({
  default: () => <div data-testid="product-suppliers-manager" />,
}));

vi.mock("@/components/catalog/ProductBundleManager", () => ({
  default: () => <div data-testid="product-bundle-manager" />,
}));

// LocationSelect reads via useRpcQuery (needs Auth + QueryClient providers this
// focused unit test doesn't wrap); stub it like the other sub-managers above.
vi.mock("@/components/locations/LocationSelect", () => ({
  LocationSelect: () => <div data-testid="location-select" />,
}));

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

const templateFixture: ProductServiceTemplate = {
  id: "TPL-AAAABBBB",
  categoryCode: "CAT-Z",
  categoryLabel: "Zeta",
  templateName: "Zulu Template",
  itemType: "product",
  vatRate: 24,
  unitLabel: "pcs",
  description: "Template description from AADE",
  sectorCode: "A",
  sectorLabel: "Sector A",
};

const catalogItemFixture: StoreCatalogItem = {
  id: "PSV-AAAABBBB",
  templateId: "TPL-AAAABBBB",
  categoryCode: "CAT-Z",
  categoryLabel: "Zeta",
  templateName: "Zulu Template",
  customName: "Zulu Product",
  defaultPrice: 12,
  vatRate: 24,
  unitLabel: "pcs",
  itemType: "product",
  isActive: true,
  isMadeInHouse: false,
  notes: null,
};

describe("CatalogItemDialog", () => {
  it("closes after the local submit promise resolves", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(undefined);

    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          customName: "Zulu Template",
          defaultPrice: 0,
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("shows template reference metadata without repeating prefilled title and description in the summary", () => {
    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const summary = screen.getByText("Category label").closest(".korvin-dialog-surface");
    expect(summary).not.toBeNull();

    const summaryRegion = summary as HTMLElement;
    expect(within(summaryRegion).getByText("Zeta")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("CAT-Z")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("Sector A")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("24%")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("Pieces")).toBeInTheDocument();
    expect(within(summaryRegion).queryByText("Zulu Template")).not.toBeInTheDocument();
    expect(
      within(summaryRegion).queryByText("Template description from AADE"),
    ).not.toBeInTheDocument();

    expect(screen.getByDisplayValue("Zulu Template")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Template description from AADE"),
    ).toBeInTheDocument();
  });

  it("keeps the components tab visible and unlocks it when made in house is enabled", async () => {
    const user = userEvent.setup();

    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const componentsTab = screen.getByRole("tab", { name: "Components" });
    expect(componentsTab).toBeDisabled();

    await user.click(screen.getByRole("switch"));

    expect(
      screen.getByRole("tablist", { name: "Catalog item sections" }),
    ).toBeInTheDocument();
    expect(componentsTab).not.toBeDisabled();
    await user.click(componentsTab);
    expect(
      screen.getByText(
        "Save this catalog item first, then return here to link the inventory components it consumes.",
      ),
    ).toBeInTheDocument();
  });

  it("saves the item type the owner picks, whatever the template's classification", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <CatalogItemDialog
        open
        mode="create"
        template={{ ...templateFixture, itemType: "service", unitLabel: "service" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const itemType = screen.getByRole("combobox", { name: "Item type" });
    expect(itemType).toHaveTextContent("Service");
    await user.click(itemType);
    await user.click(screen.getByRole("option", { name: "Product" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ itemType: "product", unitLabel: "service" })),
    );
  });

  it("saves a manual item with no classification code", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CatalogItemDialog open mode="create" manualMode onClose={vi.fn()} onSubmit={onSubmit} />);

    await user.type(screen.getByRole("textbox", { name: /Display name/ }), "Window cleaning");
    await user.click(screen.getByRole("combobox", { name: "Item type" }));
    await user.click(screen.getByRole("option", { name: "Service" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          customName: "Window cleaning",
          itemType: "service",
          manualTemplate: expect.objectContaining({ templateName: "Window cleaning", itemType: "service" }),
        }),
      ),
    );
    expect(onSubmit.mock.calls[0][0].manualTemplate.categoryCode).toBeUndefined();
  });

  it("keeps the footer actions stable when switching to suppliers", async () => {
    const user = userEvent.setup();

    render(
      <CatalogItemDialog
        open
        mode="edit"
        item={catalogItemFixture}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const saveButton = screen.getByRole("button", { name: "Update Catalog Item" });
    expect(saveButton).toBeEnabled();

    await user.click(screen.getByRole("tab", { name: "Suppliers" }));

    expect(screen.getByTestId("product-suppliers-manager")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update Catalog Item" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
