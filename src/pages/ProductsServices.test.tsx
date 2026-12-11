import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ProductServiceTemplate, StoreCatalogItem } from "@/lib/catalog-storage";

const useRpcQueryMock = vi.fn();
const toastSpy = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

vi.mock("@/lib/catalog-storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/catalog-storage")>(
    "@/lib/catalog-storage",
  );

  return {
    ...actual,
    createCatalogItem: vi.fn(),
    updateCatalogItem: vi.fn(),
    deleteCatalogItem: vi.fn(),
  };
});

vi.mock("@/components/catalog/CatalogItemDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/DeleteConfirmDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
    metrics,
    children,
    state,
  }: {
    breadcrumbs?: React.ReactNode;
    title?: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
    metrics?: React.ReactNode;
    children?: React.ReactNode;
    state?: string;
  }) => (
    <div>
      {state === "loading" ? <div data-testid="service-page-skeleton" /> : null}
      {state === "error" ? <p>Unable to load data. Please try again.</p> : null}
      {!state || state === "ready" ? (
        <>
          {metrics}
          {children}
        </>
      ) : null}
    </div>
  ),
}));

import ProductsServices from "@/pages/ProductsServices";

const CATALOG_FIXTURES: StoreCatalogItem[] = [
  {
    id: "PSV-AAAABBBB",
    templateId: "TPL-AAAABBBB",
    customName: "Apple Juice",
    defaultPrice: 10,
    vatRate: 24,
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
    vatRate: 24,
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
    vatRate: 13,
    itemType: "bundle",
    unitLabel: "set",
    isActive: true,
    notes: null,
    categoryCode: "BND",
    categoryLabel: "Bundles",
    templateName: "Bundle Template",
  },
];

const TEMPLATE_FIXTURES: ProductServiceTemplate[] = [
  {
    id: "TPL-AAAABBBB",
    categoryCode: "CAT-Z",
    categoryLabel: "Zeta",
    templateName: "Zulu Template",
    itemType: "product",
    vatRate: 24,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBC",
    categoryCode: "CAT-A",
    categoryLabel: "Alpha",
    templateName: "Stay Cleaning",
    itemType: "service",
    vatRate: 24,
    unitLabel: "hour",
    sectorCode: "I",
    sectorLabel: "Sector I",
  },
  {
    id: "TPL-AAAABBBD",
    categoryCode: "CAT-B",
    categoryLabel: "Bakery",
    templateName: "Template 03",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBE",
    categoryCode: "CAT-C",
    categoryLabel: "Cleaning",
    templateName: "Template 04",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBF",
    categoryCode: "CAT-D",
    categoryLabel: "Dining",
    templateName: "Template 05",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBG",
    categoryCode: "CAT-E",
    categoryLabel: "Events",
    templateName: "Template 06",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBH",
    categoryCode: "CAT-F",
    categoryLabel: "Food",
    templateName: "Template 07",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBI",
    categoryCode: "CAT-G",
    categoryLabel: "Gifts",
    templateName: "Template 08",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBJ",
    categoryCode: "CAT-H",
    categoryLabel: "Health",
    templateName: "Template 09",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBK",
    categoryCode: "CAT-I",
    categoryLabel: "Insurance",
    templateName: "Template 10",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBL",
    categoryCode: "CAT-J",
    categoryLabel: "Jewelry",
    templateName: "Template 11",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
  {
    id: "TPL-AAAABBBM",
    categoryCode: "CAT-K",
    categoryLabel: "Kitchen",
    templateName: "Template 12",
    itemType: "product",
    vatRate: 13,
    unitLabel: "pcs",
    sectorCode: "A",
    sectorLabel: "Sector A",
  },
];

const getFirstDataRowText = (table: HTMLElement) => {
  const rows = within(table).getAllByRole("row");
  const firstDataRow = rows[1];

  return firstDataRow.textContent?.replace(/\s+/g, " ").trim() ?? "";
};

function getTemplateMatches(args?: {
  query?: string;
  type?: string[];
  sector?: string[];
}) {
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

function buildProductsPageData(args?: {
  query?: string;
  type?: string[];
  sector?: string[];
}) {
  const templates = getTemplateMatches(args);
  const activeCatalogCount = CATALOG_FIXTURES.filter((item) => item.isActive)
    .length;

  return {
    catalog: CATALOG_FIXTURES,
    templates,
    metrics: {
      catalogCount: CATALOG_FIXTURES.length,
      activeCatalogCount,
      inactiveCatalogCount: CATALOG_FIXTURES.length - activeCatalogCount,
      templateCount: templates.length,
    },
  };
}

describe("/operations/products-services", () => {
  // useRpcQuery is dispatched by the dotted RPC name (first arg): the page-data
  // query returns {templates,...}; the catalog list query returns the rows.
  const setRpcResponses = (opts?: {
    pageData?: unknown;
    pageDataPending?: boolean;
    catalog?: StoreCatalogItem[] | undefined;
    catalogPending?: boolean;
    catalogError?: unknown;
  }) => {
    // TanStack Query returns referentially stable data per query key; the
    // mock must too, or the table's data identity churns every render.
    const pageDataCache = new Map<string, unknown>();
    useRpcQueryMock.mockImplementation((query: unknown, args?: unknown) => {
      if (query === "catalog.listCatalogItems") {
        return {
          data: opts && "catalog" in opts ? opts.catalog : CATALOG_FIXTURES,
          isPending: opts?.catalogPending ?? false,
          error: opts?.catalogError ?? null,
        };
      }
      let pageData: unknown;
      if (opts && "pageData" in opts) {
        pageData = opts.pageData;
      } else {
        const key = JSON.stringify(args ?? {});
        if (!pageDataCache.has(key)) {
          pageDataCache.set(
            key,
            buildProductsPageData(
              args as { query?: string; type?: string[]; sector?: string[] },
            ),
          );
        }
        pageData = pageDataCache.get(key);
      }
      return {
        data: pageData,
        isPending: opts?.pageDataPending ?? false,
        error: null,
      };
    });
  };

  beforeEach(() => {
    toastSpy.mockReset();
    useRpcQueryMock.mockReset();
    setRpcResponses();
  });

  it("keeps cached catalog rows visible while the page syncs in the background", async () => {
    render(<ProductsServices />);

    expect(screen.queryByTestId("service-page-skeleton")).not.toBeInTheDocument();
    expect(await screen.findByText("Apple Juice")).toBeInTheDocument();
  });

  it("keeps the rows it loaded last when a refresh fails, and says so", async () => {
    setRpcResponses({ catalogError: new Error("The business file is locked.") });
    render(<ProductsServices />);

    expect(await screen.findByText("Apple Juice")).toBeInTheDocument();
    expect(screen.getByText("This list couldn't be refreshed. It shows what was loaded last.")).toBeInTheDocument();
  });

  it("shows the route skeleton instead of empty states before the first page-data result resolves", () => {
    setRpcResponses({
      pageData: undefined,
      pageDataPending: true,
      catalog: undefined,
      catalogPending: true,
    });

    render(<ProductsServices />);

    expect(screen.getByTestId("service-page-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("Your catalog is empty")).not.toBeInTheDocument();
    expect(screen.queryByText("No templates available right now")).not.toBeInTheDocument();
  });

  it("filters the store catalog, updates result counts, and resets cleanly", async () => {
    const user = userEvent.setup();

    render(<ProductsServices />);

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
    await user.click(within(filterPopover).getByText("Only active"));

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

    render(<ProductsServices />);

    expect(await screen.findByText("Apple Juice")).toBeInTheDocument();

    const storeCatalogSection = screen.getByRole("tabpanel", { name: "Store catalog" });
    const catalogTable = within(storeCatalogSection).getByRole("table");

    await user.click(within(catalogTable).getByRole("button", { name: "Price" }));
    expect(getFirstDataRowText(catalogTable)).toContain("Apple Juice");

    await user.click(within(catalogTable).getByRole("button", { name: "Price" }));
    expect(getFirstDataRowText(catalogTable)).toContain("Cleaning Service");
  });

  it("applies template type and sector filters and shows a zero-record state for unmatched search", async () => {
    const user = userEvent.setup();

    render(<ProductsServices />);

    await user.click(await screen.findByRole("tab", { name: "Template library" }));

    expect(await screen.findByText(/Showing 12 of 12/)).toBeInTheDocument();

    // Search now lives in the toolbar's expandable field, which sits ABOVE
    // the control row rather than inside it — scope via the toolbar root.
    const templateSearch = screen.getByPlaceholderText(
      /Search by name, category or code/i,
    );
    const templateToolbar = within(
      templateSearch.closest("div.flex.w-full.flex-col") as HTMLElement,
    ).getByRole("toolbar");

    // Type and Sector are now separate faceted filter popovers.
    await user.click(within(templateToolbar).getByRole("button", { name: /^Type/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByText("Services"),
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
    // The Sector cell reads the filter's words for the section, not the service's sectorLabel.
    const stayRow = screen.getByText("Stay Cleaning").closest("tr")!;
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

    render(<ProductsServices />);

    await user.click(await screen.findByRole("tab", { name: "Template library" }));

    // 12 templates fit the default page of 20.
    expect(await screen.findByText(/Showing 12 of 12/)).toBeInTheDocument();
    const templateRow = screen.getByText("Zulu Template").closest("tr") as HTMLElement;
    expect(within(templateRow).getByText("CAT-Z")).toBeInTheDocument();
    expect(within(templateRow).getByText("Product")).toBeInTheDocument();
    expect(within(templateRow).getByText("Section A — Agriculture, forestry and fishing")).toBeInTheDocument();
    expect(within(templateRow).queryByText("Zeta")).not.toBeInTheDocument();

    const templateTable = screen
      .getByRole("button", { name: "Template" })
      .closest("table") as HTMLElement;

    // 12 data rows + 1 header row on one page, so no page controls.
    expect(within(templateTable).getAllByRole("row")).toHaveLength(13);
    const templateTableWrapper = templateTable.closest(
      "div.flex.w-full.flex-col",
    ) as HTMLElement;
    expect(within(templateTableWrapper).queryByText(/Page 1 of 1/)).toBeNull();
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
