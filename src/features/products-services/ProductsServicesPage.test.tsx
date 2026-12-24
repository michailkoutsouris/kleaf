import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import ProductsServicesPage from "./ProductsServicesPage";
import type { ProductServiceTemplate, StoreCatalogItem } from "./catalog-storage";
import { PageActionsProvider } from "@/context/PageActionsContext";
import { queryClient } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcFixture, type SentArgs } from "@/test/service";

const CATALOG_FIXTURES = [
  {
    id: "PSV-AAAABBBB",
    templateId: "TPL-AAAABBBB",
    customName: "Apple Juice",
    defaultPrice: 10,
    itemType: "product",
    unitLabel: "pcs",
    isActive: true,
    notes: null,
    categoryCode: "BEV",
    categoryLabel: "Beverages",
    templateName: "Beverage Template",
  },
  {
    id: "PSV-AAAABBBC",
    templateId: "TPL-AAAABBBC",
    customName: "Cleaning Service",
    defaultPrice: 30,
    itemType: "service",
    unitLabel: "hour",
    isActive: false,
    notes: null,
    categoryCode: "SER",
    categoryLabel: "Services",
    templateName: "Service Template",
  },
  {
    id: "PSV-AAAABBBD",
    templateId: "TPL-AAAABBBD",
    customName: "Breakfast Bundle",
    defaultPrice: 20,
    itemType: "bundle",
    unitLabel: "set",
    isActive: true,
    notes: null,
    categoryCode: "BND",
    categoryLabel: "Bundles",
    templateName: "Bundle Template",
  },
] as StoreCatalogItem[];

const TEMPLATE_FIXTURES = [
  {
    id: "TPL-AAAABBBB",
    categoryCode: "CAT-Z",
    categoryLabel: "Zeta",
    templateName: "Zulu Template",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBC",
    categoryCode: "CAT-A",
    categoryLabel: "Alpha",
    templateName: "Stay Cleaning",
    itemType: "service",
    unitLabel: "hour",
    sectorCode: "I",
  },
  {
    id: "TPL-AAAABBBD",
    categoryCode: "CAT-B",
    categoryLabel: "Bakery",
    templateName: "Template 03",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBE",
    categoryCode: "CAT-C",
    categoryLabel: "Cleaning",
    templateName: "Template 04",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBF",
    categoryCode: "CAT-D",
    categoryLabel: "Dining",
    templateName: "Template 05",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBG",
    categoryCode: "CAT-E",
    categoryLabel: "Events",
    templateName: "Template 06",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBH",
    categoryCode: "CAT-F",
    categoryLabel: "Food",
    templateName: "Template 07",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBI",
    categoryCode: "CAT-G",
    categoryLabel: "Gifts",
    templateName: "Template 08",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBJ",
    categoryCode: "CAT-H",
    categoryLabel: "Health",
    templateName: "Template 09",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBK",
    categoryCode: "CAT-I",
    categoryLabel: "Insurance",
    templateName: "Template 10",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBL",
    categoryCode: "CAT-J",
    categoryLabel: "Jewelry",
    templateName: "Template 11",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
  {
    id: "TPL-AAAABBBM",
    categoryCode: "CAT-K",
    categoryLabel: "Kitchen",
    templateName: "Template 12",
    itemType: "product",
    unitLabel: "pcs",
    sectorCode: "A",
  },
] as ProductServiceTemplate[];

const getFirstDataRowText = (table: HTMLElement) => {
  const rows = within(table).getAllByRole("row");
  const firstDataRow = rows[1];

  return firstDataRow.textContent?.replace(/\s+/g, " ").trim() ?? "";
};

function getTemplateMatches(args?: SentArgs<"catalog.listTemplates">) {
  const normalizedQuery = args?.query?.trim().toLowerCase() ?? "";

  return TEMPLATE_FIXTURES.filter((template) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      `${template.templateName} ${template.categoryLabel} ${template.categoryCode}`
        .toLowerCase()
        .includes(normalizedQuery);

    // The server takes every chosen type and sector (service/src/routes/catalog.ts).
    const matchesType = !args?.type || args.type.includes(template.itemType);
    const matchesSector = !args?.sector || args.sector.includes(template.sectorCode ?? "");

    return matchesQuery && matchesType && matchesSector;
  });
}

/**
 * The local service: the starter templates for the search it is asked
 * (`templates`), and the catalog (`catalog`: a promise that never settles is
 * still loading, a Response is its answer as sent).
 */
let catalog: RpcFixture<"catalog.listCatalogItems"> | Response | Promise<never> = CATALOG_FIXTURES;
let templates: typeof getTemplateMatches | Promise<never> = getTemplateMatches;
beforeEach(() => {
  catalog = CATALOG_FIXTURES;
  templates = getTemplateMatches;
  serveRpc({
    "catalog.listTemplates": (args) => (typeof templates === "function" ? templates(args) : templates),
    "catalog.listCatalogItems": () => catalog,
  });
});

const renderPage = () =>
  renderInApp(
    <PageActionsProvider>
      <MemoryRouter initialEntries={["/operations/products-services"]}>
        <ProductsServicesPage />
      </MemoryRouter>
    </PageActionsProvider>,
    { business: { currency: "EUR" } },
  );

describe("/operations/products-services", () => {
  it("keeps the catalog rows it has on screen while it reads them again", async () => {
    renderPage();
    await screen.findByText(/Showing 3 of 3/);

    catalog = new Promise<never>(() => {});
    void queryClient.invalidateQueries();
    await waitFor(() => expect(queryClient.isFetching()).toBeGreaterThan(0));

    expect(screen.queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument();
    expect(screen.getByText("Apple Juice")).toBeInTheDocument();
  });

  it("keeps the rows it loaded last when a refresh fails, and says so", async () => {
    renderPage();
    await screen.findByText(/Showing 3 of 3/);

    catalog = refusal("INTERNAL_ERROR", "The business file is locked.", 500);
    await queryClient.refetchQueries({ queryKey: ["rpc", "catalog", "listCatalogItems"] });

    expect(await screen.findByText("This list couldn't be refreshed. It shows what was loaded last.")).toBeInTheDocument();
    expect(screen.getByText("Apple Juice")).toBeInTheDocument();
  });

  it("shows the route skeleton instead of empty states before the first page-data result resolves", async () => {
    templates = new Promise<never>(() => {});
    catalog = new Promise<never>(() => {});

    renderPage();

    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    await waitFor(() => expect(queryClient.isFetching()).toBeGreaterThan(0));
    expect(screen.queryByText("Your catalog is empty")).not.toBeInTheDocument();
    expect(screen.queryByText("No templates available right now")).not.toBeInTheDocument();
  });

  it("filters the store catalog, updates result counts, and resets cleanly", async () => {
    const user = userEvent.setup();

    renderPage();

    expect(await screen.findByText("Apple Juice")).toBeInTheDocument();

    const storeCatalogSection = screen.getByRole("tabpanel", { name: "Store catalog" });
    const catalogSearchInput = within(storeCatalogSection).getByPlaceholderText(
      /Search catalog/i,
    );

    expect(
      within(storeCatalogSection).getByText(/Showing 3 of 3/),
    ).toBeInTheDocument();

    await user.type(catalogSearchInput, "cleaning");

    await waitFor(() => {
      expect(
        within(storeCatalogSection).getByText(/Showing 1 of 3/),
      ).toBeInTheDocument();
    });

    // Faceted status filter (column meta) — the popover lists checkbox rows.
    // Scope to the toolbar: the column header renders a "Status" sort button too.
    const catalogToolbar = within(storeCatalogSection).getByRole("toolbar");
    await user.click(
      within(catalogToolbar).getByRole("button", { name: /Status/ }),
    );

    const filterPopover = await screen.findByRole("dialog");
    await user.click(within(filterPopover).getByText("Active"));

    // The faceted popover is modal: while it is open the rest of the page is
    // aria-hidden, so dismiss it before reaching for the toolbar again.
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(
        within(storeCatalogSection).getByText(/Showing 0 of 3/),
      ).toBeInTheDocument();
      expect(
        within(storeCatalogSection).getByText("No results found"),
      ).toBeInTheDocument();
    });

    // The toolbar's Clear all resets every column filter, search included.
    await user.click(
      within(storeCatalogSection).getByRole("button", { name: "Clear all" }),
    );

    await waitFor(() => {
      expect(
        within(storeCatalogSection).getByText(/Showing 3 of 3/),
      ).toBeInTheDocument();
      expect(within(storeCatalogSection).getByText("Apple Juice")).toBeInTheDocument();
    });
  });

  it("sorts store catalog rows by price ascending and descending", async () => {
    const user = userEvent.setup();

    renderPage();

    expect(await screen.findByText("Apple Juice")).toBeInTheDocument();

    const storeCatalogSection = screen.getByRole("tabpanel", { name: "Store catalog" });
    const catalogTable = within(storeCatalogSection).getByRole("table");

    await user.click(within(catalogTable).getByRole("button", { name: "Selling price" }));
    expect(getFirstDataRowText(catalogTable)).toContain("Apple Juice");

    await user.click(within(catalogTable).getByRole("button", { name: "Selling price" }));
    expect(getFirstDataRowText(catalogTable)).toContain("Cleaning Service");
  });

  it("changes the ticked catalog items at once, from their own price and status", async () => {
    const user = userEvent.setup();
    const service = serveRpc({
      "catalog.listCatalogItems": CATALOG_FIXTURES.map((item) => ({ ...item, version: 3 })),
      "catalog.updateCatalogItems": (args) => ({ changed: args.items.length }),
    });
    renderPage();
    await user.click(await screen.findByRole("checkbox", { name: "Select Apple Juice" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Cleaning Service" }));
    await user.click(screen.getByRole("button", { name: "Change 2 selected" }));
    const dialog = within(screen.getByRole("dialog", { name: "Change selected items" }));
    // A catalog item has one price, and no category of its own.
    expect(dialog.queryByRole("combobox", { name: "Category" })).not.toBeInTheDocument();
    await user.click(dialog.getByRole("combobox", { name: "Price" }));
    await user.click(await screen.findByRole("option", { name: "Selling price" }));
    await user.type(dialog.getByRole("spinbutton", { name: "Percent" }), "-10");
    await user.click(dialog.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Inactive" }));
    expect(within(dialog.getByRole("list", { name: "New prices" })).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Apple Juice€10.00→€9.00",
      "Cleaning Service€30.00→€27.00",
    ]);
    await user.click(dialog.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("catalog.updateCatalogItems")).toMatchObject({
      items: [{ id: "PSV-AAAABBBB", expectedVersion: 3 }, { id: "PSV-AAAABBBC", expectedVersion: 3 }],
      set: { isActive: false },
      price: { field: "defaultPrice", percent: -10 },
    });
  });

  it("applies template type and sector filters and shows a zero-record state for unmatched search", async () => {
    const user = userEvent.setup();

    renderPage();

    await user.click(await screen.findByRole("tab", { name: "Template library" }));

    expect(await screen.findByText(/Showing 12 of 12/)).toBeInTheDocument();

    // The search field unfolds above the control row, not inside it: scope via the toolbar root.
    const templateToolbar = within(screen.getByRole("tabpanel", { name: "Template library" })).getByRole("toolbar");

    await user.click(within(templateToolbar).getByRole("button", { name: /^Type/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByText("Service"),
    );
    await user.keyboard("{Escape}");

    await user.click(within(templateToolbar).getByRole("button", { name: /^Sector/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByText("Section I — Accommodation and food service activities"),
    );
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.getByText(/Showing 1 of 1/)).toBeInTheDocument();
      expect(screen.getByText("Stay Cleaning")).toBeInTheDocument();
    });
    // The Sector cell reads the filter's words for the section.
    const stayRow = screen.getByRole("row", { name: /Stay Cleaning/ });
    expect(within(stayRow).getByText("Section I — Accommodation and food service activities")).toBeInTheDocument();
    expect(within(stayRow).queryByText("Sector I")).toBeNull();

    // Each active faceted filter clears from its own X affordance.
    await user.click(
      within(templateToolbar).getByRole("button", { name: /Clear Type/ }),
    );
    await user.click(
      within(templateToolbar).getByRole("button", { name: /Clear Sector/ }),
    );

    const refreshedTemplateSearch = await screen.findByPlaceholderText(
      /Search by name, category or code/i,
    );
    fireEvent.input(refreshedTemplateSearch, {
      target: { value: "template-not-found" },
    });

    await waitFor(() => {
      expect(
        screen.getByText("No templates match your search yet."),
      ).toBeInTheDocument();
    });
  });

  it("shows every template on one page and sorts the merged templates", async () => {
    const user = userEvent.setup();

    renderPage();

    await user.click(await screen.findByRole("tab", { name: "Template library" }));

    // 12 templates fit the default page of 20.
    expect(await screen.findByText(/Showing 12 of 12/)).toBeInTheDocument();
    const templateRow = screen.getByRole("row", { name: /Zulu Template/ });
    expect(within(templateRow).getByText("CAT-Z")).toBeInTheDocument();
    expect(within(templateRow).getByText("Product")).toBeInTheDocument();
    expect(within(templateRow).getByText("Section A — Agriculture, forestry and fishing")).toBeInTheDocument();
    expect(within(templateRow).queryByText("Zeta")).not.toBeInTheDocument();

    const templatePanel = screen.getByRole("tabpanel", { name: "Template library" });
    const templateTable = within(templatePanel).getByRole("table");

    // 12 data rows + 1 header row on one page, so no page controls.
    expect(within(templateTable).getAllByRole("row")).toHaveLength(13);
    expect(within(templatePanel).queryByText(/Page 1 of 1/)).toBeNull();
    await user.click(
      within(templateTable).getByRole("button", { name: "Template" }),
    );
    expect(getFirstDataRowText(templateTable)).toContain("Stay Cleaning");

    await user.click(
      within(templateTable).getByRole("button", { name: "Template" }),
    );
    expect(getFirstDataRowText(templateTable)).toContain("Zulu Template");
  });
});
