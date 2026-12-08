import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import type { ProductServiceTemplate, StoreCatalogItem } from "@/lib/storage";

// The dialog saves through these; the tests check what it sends.
const { createCatalogItem, updateCatalogItem } = vi.hoisted(() => ({ createCatalogItem: vi.fn(), updateCatalogItem: vi.fn() }));
vi.mock("@/lib/storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage")),
  createCatalogItem,
  updateCatalogItem,
}));

vi.mock("@/hooks/use-organization-currency", () => ({
  useOrganizationCurrency: () => ({
    currencyCode: "EUR",
  }),
}));

// The quick-add's inventory categories come over RPC; these tests load none.
vi.mock("@/lib/rpc-hooks", async () => ({
  ...(await vi.importActual<typeof import("@/lib/rpc-hooks")>("@/lib/rpc-hooks")),
  useRpcQuery: () => ({ data: undefined }),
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

// The business file's tax groups, as a Greek business file's setup seeded them.
vi.mock("@/hooks/use-tax-settings", () => {
  const code = (id: string, rate: number, label: string) => ({ id, label: { en: label }, rate, kind: "standard", note: {}, applyOnTop: false });
  const settings = {
    taxCodes: [code("vat-24", 24, "VAT 24%"), code("vat-13", 13, "VAT 13%")],
    taxGroups: [
      { id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] },
      { id: "vat-13", label: { en: "VAT 13%" }, codes: ["vat-13"] },
    ],
    defaultTaxGroup: "vat-24",
  };
  return { useTaxSettings: () => ({ settings, loaded: true, language: "en", wording: (w: Record<string, string>) => w?.en ?? "" }) };
});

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

beforeEach(() => {
  createCatalogItem.mockReset().mockResolvedValue(catalogItemFixture);
  updateCatalogItem.mockReset().mockResolvedValue(catalogItemFixture);
});

describe("CatalogItemDialog", () => {
  it("creates the item from its template, reports it and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() => {
      expect(createCatalogItem).toHaveBeenCalledWith(
        expect.objectContaining({
          customName: "Zulu Template",
          defaultPrice: 0,
          templateId: templateFixture.id,
          template: templateFixture,
        }),
      );
      expect(onSaved).toHaveBeenCalledWith(catalogItemFixture);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("updates the item it edits", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<CatalogItemDialog open mode="edit" item={catalogItemFixture} onClose={vi.fn()} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: "Update Catalog Item" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(catalogItemFixture));
    expect(updateCatalogItem).toHaveBeenCalledWith(catalogItemFixture.id, expect.objectContaining({ customName: "Zulu Product" }));
    expect(createCatalogItem).not.toHaveBeenCalled();
  });

  it("shows template reference metadata without repeating prefilled title and description in the summary", () => {
    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={vi.fn()}
      />,
    );

    // The classification is a section of facts: shown, not edited.
    const summary = screen.getByRole("heading", { name: "Classification" }).closest("section");
    expect(summary).not.toBeNull();

    const summaryRegion = summary as HTMLElement;
    expect(within(summaryRegion).getByText("Zeta")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("CAT-Z")).toBeInTheDocument();
    expect(within(summaryRegion).getByText("Sector A")).toBeInTheDocument();
    expect(within(summaryRegion).queryByText("Zulu Template")).not.toBeInTheDocument();
    expect(
      within(summaryRegion).queryByText("Template description from AADE"),
    ).not.toBeInTheDocument();

    expect(screen.getByDisplayValue("Zulu Template")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Template description from AADE"),
    ).toBeInTheDocument();
  });

  it("shows where components will be linked once made in house is enabled on a new item", async () => {
    const user = userEvent.setup();

    render(
      <CatalogItemDialog
        open
        mode="create"
        template={templateFixture}
        onClose={vi.fn()}
      />,
    );

    // One scrolling page: no tabs hide a part of the form.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    const hint = "Save this catalog item first, then return here to link the inventory components it consumes.";
    expect(screen.queryByText(hint)).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Made in house" }));

    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("saves the item type the owner picks, whatever the template's classification", async () => {
    const user = userEvent.setup();
    render(
      <CatalogItemDialog
        open
        mode="create"
        template={{ ...templateFixture, itemType: "service", unitLabel: "service" }}
        onClose={vi.fn()}
      />,
    );

    const itemType = screen.getByRole("combobox", { name: "Item type" });
    expect(itemType).toHaveTextContent("Service");
    await user.click(itemType);
    await user.click(screen.getByRole("option", { name: "Product" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() =>
      expect(createCatalogItem).toHaveBeenCalledWith(expect.objectContaining({ itemType: "product", unitLabel: "service" })),
    );
  });

  it("offers the business file's tax groups, starting from the business default, and saves the one picked", async () => {
    const user = userEvent.setup();
    render(<CatalogItemDialog open mode="create" manualMode onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /Display name/ }), "Window cleaning");
    const taxGroup = screen.getByRole("combobox", { name: "Tax group" });
    expect(taxGroup).toHaveTextContent("VAT 24%");
    await user.click(taxGroup);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["VAT 24%", "VAT 13%"]);
    await user.click(screen.getByRole("option", { name: "VAT 13%" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    // vatRate follows the group for the documents still on a single rate (#45).
    await waitFor(() => expect(createCatalogItem).toHaveBeenCalledWith(expect.objectContaining({ taxGroupId: "vat-13", vatRate: 13 })));
  });

  it("shows an item's own tax group when editing it", () => {
    render(
      <CatalogItemDialog
        open
        mode="edit"
        item={{ ...catalogItemFixture, taxGroupId: "vat-13" }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Tax group" })).toHaveTextContent("VAT 13%");
  });

  it.each([
    ["an empty", "", "service"],
    ["a non-numeric", "n/a", "product"],
  ])("keeps the owner's item type with %s classification code (regression: the old classifiers disagreed on these)", async (_, code, itemType) => {
    const user = userEvent.setup();
    render(
      <CatalogItemDialog
        open
        mode="create"
        template={{ ...templateFixture, categoryCode: code, itemType: itemType === "service" ? "product" : "service" }}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Item type" }));
    await user.click(screen.getByRole("option", { name: itemType === "service" ? "Service" : "Product" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() => expect(createCatalogItem).toHaveBeenCalledWith(expect.objectContaining({ itemType })));
  });

  it("saves a manual item with no classification code", async () => {
    const user = userEvent.setup();
    render(<CatalogItemDialog open mode="create" manualMode onClose={vi.fn()} />);

    await user.type(screen.getByRole("textbox", { name: /Display name/ }), "Window cleaning");
    await user.click(screen.getByRole("combobox", { name: "Item type" }));
    await user.click(screen.getByRole("option", { name: "Service" }));
    await user.click(screen.getByRole("button", { name: "Add Catalog Item" }));

    await waitFor(() =>
      expect(createCatalogItem).toHaveBeenCalledWith(
        expect.objectContaining({
          customName: "Window cleaning",
          itemType: "service",
          manualTemplate: expect.objectContaining({ templateName: "Window cleaning", itemType: "service" }),
        }),
      ),
    );
    expect(createCatalogItem.mock.calls[0][0].manualTemplate.categoryCode).toBeUndefined();
  });

  it("shows a saved item's suppliers on the same page as its details, under the same footer", () => {
    render(
      <CatalogItemDialog
        open
        mode="edit"
        item={catalogItemFixture}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue(catalogItemFixture.customName)).toBeInTheDocument();
    expect(screen.getByTestId("product-suppliers-manager")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update Catalog Item" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
