import { useEffect, useMemo, useState } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import {
  DataTableToolbar,
  FacetedFilters,
  type FilterToolbarSection as FilterSection,
  type FilterValues,
} from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { StaleDataNotice } from "@/components/ui/state";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import { CATALOG_IMPORT, ImportDialog } from "@/components/import/ImportDialog";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { useRowDelete } from "@/hooks/use-row-delete";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { SECTION_IDENTITY_ICONS } from "@/lib/section-icons";
import {
  type ProductServiceItemType,
  type ProductServiceTemplate,
  type StoreCatalogItem,
  deleteCatalogItem,
  updateCatalogItem,
} from "@/lib/storage";
import { NACE_SECTOR } from "@/lib/naceSectors";
import { formatNumber } from "@/lib/formats";
import { formatUnitLabel } from "@/lib/unit-options";
import { BookOpenTextIcon, PlusIcon, PencilIcon, TrashIcon, CheckCircleIcon, ProhibitIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

const TEMPLATE_LIMIT = 2000;
const ProductsServicesIcon = SECTION_IDENTITY_ICONS.productsServices;

type TemplateFilter = "all" | ProductServiceItemType;

type ProductsPageMetrics = {
  catalogCount: number;
  productCount: number;
  serviceCount: number;
  activeCatalogCount: number;
  inactiveCatalogCount: number;
  templateCount: number;
};

const ProductsServices = () => {
  const { toast } = useToast();

  useEffect(() => {
    const appName = "kleaf";
    const pageTitle = t("Products & Services");
    document.title = `${appName} - ${pageTitle}`;
  }, []);
  const [templateQuery, setTemplateQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [templateFilters, setTemplateFilters] = useState<FilterValues>({
    type: [],
    sector: [],
  });
  const [tab, setTab] = useState("catalog");
  const [selectedTemplate, setSelectedTemplate] =
    useState<ProductServiceTemplate | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"template" | "manual">(
    "template",
  );
  const [editingItem, setEditingItem] = useState<StoreCatalogItem | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const { formatAmount, currencyCode } = useOrganizationCurrency();

  const templateFilterSections: FilterSection[] = useMemo(
    () => [
      {
        key: "type",
        title: t("Type"),
        options: [
          { value: "product", label: t("Products") },
          { value: "service", label: t("Services") },
        ],
      },
      {
        key: "sector",
        title: t("Sector"),
        options: NACE_SECTOR.options(),
      },
    ],
    [],
  );

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedQuery(templateQuery.trim());
    }, 400);
    return () => clearTimeout(handle);
  }, [templateQuery]);

  // Derive single API values from multi-select filters
  const activeTypeFilter: TemplateFilter =
    templateFilters.type.length === 1
      ? (templateFilters.type[0] as TemplateFilter)
      : "all";
  const activeSectorFilter: string =
    templateFilters.sector.length === 1 ? templateFilters.sector[0] : "all";

  const productQueryArgs = useMemo(
    () => ({
      query: debouncedQuery || undefined,
      type: activeTypeFilter !== "all" ? activeTypeFilter : undefined,
      sector: activeSectorFilter !== "all" ? activeSectorFilter : undefined,
      limit: TEMPLATE_LIMIT,
      includeCatalog: false,
    }),
    [activeSectorFilter, activeTypeFilter, debouncedQuery],
  );
  const catalogListArgs = useMemo(() => ({}), []);
  const catalogNameSort = useMemo(
    () => (left: StoreCatalogItem, right: StoreCatalogItem) => {
      const leftActive = left.isActive !== false ? 1 : 0;
      const rightActive = right.isActive !== false ? 1 : 0;
      if (leftActive !== rightActive) {
        return rightActive - leftActive;
      }
      return left.customName.localeCompare(right.customName);
    },
    [],
  );

  // The rows found last stay up while the next search or filter is read.
  const { data: productsData } = useRpcQuery(
    api.pageData.getProductsServicesPageData,
    productQueryArgs,
    { placeholderData: (previous: unknown) => previous },
  );
  const hasResolvedProductsPage = productsData !== undefined;

  const {
    data: catalogRows,
    isPending: catalogInitialLoading,
    error: catalogServerError,
    refetch: reloadCatalog,
  } = useRpcQuery<StoreCatalogItem[]>(
    api.catalog.listCatalogItems,
    catalogListArgs,
  );
  const catalog = useMemo(
    () => [...(catalogRows ?? [])].sort(catalogNameSort),
    [catalogRows, catalogNameSort],
  );
  const hasResolvedCatalog = catalogRows !== undefined;
  const remove = useRowDelete<StoreCatalogItem>(
    catalog,
    async (item, { cascade }) => {
      try {
        await deleteCatalogItem(item.id, cascade);
      } catch (error) {
        if (error instanceof Error && error.message.includes("linked sales")) {
          throw new Error(t("You cannot delete this item because recorded sales still reference it."));
        }
        throw error;
      }
    },
    { rowId: (item) => item.id, name: (item) => item.customName, entityType: "product_service" },
  );

  // Stable reference per query result — the table's data identity drives
  // TanStack Table's auto-reset behavior.
  const templates = useMemo(
    () =>
      ((productsData as { templates?: ProductServiceTemplate[] } | undefined)
        ?.templates ?? []) as ProductServiceTemplate[],
    [productsData],
  );
  // Client-side filtering for multi-select (API only handles single values)
  const filteredTemplates = useMemo(() => {
    return templates.filter((tpl) => {
      const matchesType =
        templateFilters.type.length <= 1 ||
        templateFilters.type.includes(tpl.itemType);
      const matchesSector =
        templateFilters.sector.length <= 1 ||
        !tpl.sectorCode ||
        templateFilters.sector.includes(tpl.sectorCode);
      return matchesType && matchesSector;
    });
  }, [templates, templateFilters]);

  const activeCatalogCount = useMemo(
    () => catalog.filter((item) => item.isActive).length,
    [catalog],
  );

  const inactiveCatalogCount = useMemo(
    () => Math.max(0, catalog.length - activeCatalogCount),
    [activeCatalogCount, catalog.length],
  );

  const metrics = useMemo<ProductsPageMetrics>(() => {
    return {
      catalogCount: catalog.length,
      productCount: catalog.filter((item) => item.itemType === "product").length,
      serviceCount: catalog.filter((item) => item.itemType === "service").length,
      activeCatalogCount,
      inactiveCatalogCount,
      templateCount: templates.length,
    };
  }, [
    activeCatalogCount,
    catalog,
    inactiveCatalogCount,
    templates.length,
  ]);

  const showInitialSkeleton =
    catalogInitialLoading && !hasResolvedCatalog;

  const openCreateDialog = (template: ProductServiceTemplate) => {
    setCreateMode("template");
    setSelectedTemplate(template);
    setCreateDialogOpen(true);
  };

  const openManualCreateDialog = () => {
    setCreateMode("manual");
    setSelectedTemplate(null);
    setCreateDialogOpen(true);
  };

  const closeCreateDialog = () => {
    setCreateDialogOpen(false);
    setSelectedTemplate(null);
    setCreateMode("template");
  };

  const openEditDialog = (item: StoreCatalogItem) => {
    setEditingItem(item);
    setEditDialogOpen(true);
  };

  const closeEditDialog = () => {
    setEditDialogOpen(false);
    setEditingItem(null);
  };

  const handleToggleActive = async (
    item: StoreCatalogItem,
    nextState: boolean,
  ) => {
    setTogglingId(item.id);
    try {
      await updateCatalogItem(item.id, { isActive: nextState });
      toast({
        title: nextState ? t("Item reactivated") : t("Item deactivated"),
        description: nextState
          ? t("The entry is available for new sales.")
          : t("Existing sales keep their link, but new ones cannot use it."),
          actions: [toastLinks.catalog()],
      });
    } catch (error) {
      console.error("Failed to toggle catalog item", error);
      toast({
        title: t("Unable to change status"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setTogglingId(null);
    }
  };

  const getCatalogDetailLabels = (item: StoreCatalogItem) =>
    [
      item.managedFromInventory ? t("Managed from inventory") : null,
      item.isMadeInHouse ? t("Made in house") : null,
      (item.supplierCount || 0) > 0
        ? `${item.supplierCount} ${t("suppliers")}`
        : null,
      (item.componentCount || 0) > 0
        ? `${item.componentCount} ${
            item.compositionType === "bundle"
              ? t("bundle items")
              : t("components")
          }`
        : null,
    ].filter((label): label is string => Boolean(label));

  const templateColumns = useMemo<ColumnDef<ProductServiceTemplate>[]>(() => {
    const defs: ColumnDef<ProductServiceTemplate>[] = [
      {
        id: "code",
        accessorFn: (template) =>
          template.categoryCode || template.categoryLabel || t("Not recorded"),
        cell: ({ getValue }) => (
          <DataTableCodeText>{String(getValue())}</DataTableCodeText>
        ),
        meta: { label: t("Code") },
      },
      {
        id: "template",
        accessorKey: "templateName",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.templateName}</DataTablePrimaryText>,
        meta: { label: t("Template"), truncate: true },
        enableHiding: false,
      },
      {
        id: "type",
        accessorKey: "itemType",
        cell: ({ row }) => (
          <Badge tone="neutral" icon={null}>
            {t(row.original.itemType)}
          </Badge>
        ),
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "sector",
        accessorKey: "sectorLabel",
        cell: ({ row }) =>
          row.original.sectorLabel ? (
            <DataTableSecondaryText>{row.original.sectorLabel}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Sector"), truncate: true },
      },
      {
        id: "vat",
        accessorKey: "vatRate",
        cell: ({ row }) => (
          <DataTableNumericText>{row.original.vatRate}%</DataTableNumericText>
        ),
        enableSorting: false,
        meta: { label: t("VAT"), align: "right" },
      },
      {
        id: "unit",
        accessorKey: "unitLabel",
        cell: ({ row }) => formatUnitLabel(row.original.unitLabel),
        enableSorting: false,
        meta: { label: t("Unit") },
      },
    ];

    defs.push(
      rowActionsColumn<ProductServiceTemplate>(
        (row) => (
          <>
            <DataTableIconActionButton aria-label={t("Add")} onClick={() => openCreateDialog(row)}>
              <PlusIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 1 },
      ),
    );

    return defs;
  }, []);

  const templateTableInstance = useDataTable({
    data: filteredTemplates,
    columns: templateColumns,
    getRowId: (row) => String(row.id),
  });

  const catalogColumns = useMemo<ColumnDef<StoreCatalogItem>[]>(() => {
    const defs: ColumnDef<StoreCatalogItem>[] = [
      {
        id: "name",
        accessorKey: "customName",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.customName}</DataTablePrimaryText>,
        meta: {
          label: t("Name"),
          truncate: true,
          variant: "text",
          placeholder: t("Search catalog (name, code, category)..."),
          search: (item) => [item.id, item.customName, item.categoryLabel, item.categoryCode, item.templateName],
        },
        enableHiding: false,
      },
      {
        // One click away in Columns: the name already identifies the entry.
        id: "code",
        accessorKey: "id",
        cell: ({ row }) => <DataTableCodeText>{row.original.id}</DataTableCodeText>,
        meta: { label: t("Code") },
      },
      {
        id: "type",
        accessorFn: (item) => item.itemType,
        cell: ({ row }) => (
          <Badge tone="neutral" icon={null}>
            {t(row.original.itemType)}
          </Badge>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: [
            { value: "product", label: t("Products") },
            { value: "service", label: t("Services") },
            { value: "bundle", label: t("Bundles") },
          ],
        },
        enableSorting: false,
      },
      {
        id: "category",
        accessorFn: (item) => [item.categoryCode, item.categoryLabel].filter(Boolean).join(" · "),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Category"), truncate: true },
      },
      {
        id: "details",
        accessorFn: (item) => getCatalogDetailLabels(item).join(" · "),
        cell: ({ getValue }) =>
          getValue() ? (
            <DataTableSecondaryText>{String(getValue())}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Details"), truncate: true },
      },
      {
        id: "price",
        accessorKey: "defaultPrice",
        cell: ({ row }) => (
          <DataTableAmountText>{formatAmount(row.original.defaultPrice)}</DataTableAmountText>
        ),
        meta: { label: t("Price"), align: "right" },
      },
      {
        id: "vat",
        accessorKey: "vatRate",
        cell: ({ row }) => (
          <DataTableNumericText>{row.original.vatRate}%</DataTableNumericText>
        ),
        meta: { label: t("VAT"), align: "right" },
      },
      {
        id: "unit",
        accessorKey: "unitLabel",
        cell: ({ row }) => formatUnitLabel(row.original.unitLabel),
        meta: { label: t("Unit") },
      },
      {
        id: "status",
        accessorFn: (item) => (item.isActive ? "active" : "inactive"),
        // The common status is neutral; the accent is not spent on every row.
        cell: ({ row }) =>
          row.original.isActive ? (
            <Badge tone="neutral">{t("Active")}</Badge>
          ) : (
            <Badge tone="neutral">{t("Inactive")}</Badge>
          ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: [
            { value: "active", label: t("Only active") },
            { value: "inactive", label: t("Only inactive") },
          ],
        },
      },
    ];

    defs.push(
      rowActionsColumn<StoreCatalogItem>(
        (item) => (
          <>
            <DataTableIconActionButton
              onClick={() => handleToggleActive(item, !item.isActive)}
              loading={togglingId === item.id}
              aria-label={item.isActive ? t("Deactivate item") : t("Activate item")}
            >
              {item.isActive ? <ProhibitIcon /> : <CheckCircleIcon />}
            </DataTableIconActionButton>
            <DataTableIconActionButton onClick={() => openEditDialog(item)} aria-label={t("Edit catalog item")}>
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton tone="danger" onClick={() => remove.ask(item)} aria-label={t("Delete item")}>
              <TrashIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    );

    return defs;
  }, [currencyCode, togglingId, remove.ask]);

  const catalogTableInstance = useDataTable({
    data: catalog,
    columns: catalogColumns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      columnVisibility: { code: false },
    },
  });

  const hasActiveTemplateFilters =
    templateQuery.trim().length > 0 ||
    templateFilters.type.length > 0 ||
    templateFilters.sector.length > 0;

  useSetPageActions(
    <>
      <Button variant="ghost" onClick={() => setImportOpen(true)}>
        <UploadIcon />
        {t("Import")}
      </Button>
      <Button onClick={openManualCreateDialog}>
        <AnimatedAddIcon />
        {t("Add manual item")}
      </Button>
    </>,
  );

  // The list recipe (DESIGN.md) on a page with two lists: the store catalog
  // first, the template library it is filled from second. Each state has one
  // home: the shell draws loading and a failed first load, a zero state invites
  // the first record, and each table owns its "no match" line.
  // A tile opens the catalog tab with the filters it stands for.
  const showCatalog = (filters: ColumnFiltersState) => {
    setTab("catalog");
    catalogTableInstance.setColumnFilters(filters);
  };

  return (
    <>
      <ServicePageShell
        title={t("Products & Services")}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(catalogServerError) && !hasResolvedCatalog}
        onRetry={() => void reloadCatalog()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("Store catalog")}
              value={formatNumber(metrics.catalogCount)}
              chart={
                <Breakdown
                  segments={[
                    { key: "products", label: t("Products"), value: metrics.productCount, display: formatNumber(metrics.productCount), tone: "info" },
                    { key: "services", label: t("Services"), value: metrics.serviceCount, display: formatNumber(metrics.serviceCount), tone: "neutral" },
                  ]}
                />
              }
              icon={ProductsServicesIcon}
              onSelect={() => showCatalog([])}
            />
            <MetricTile
              variant="progress"
              title={t("Only active")}
              value={formatNumber(metrics.activeCatalogCount)}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.activeCatalogCount} total={metrics.catalogCount} tone="success" />}
              icon={CheckCircleIcon}
              onSelect={() => showCatalog([{ id: "status", value: ["active"] }])}
            />
            <MetricTile
              variant="progress"
              title={t("Only inactive")}
              value={formatNumber(metrics.inactiveCatalogCount)}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.inactiveCatalogCount} total={metrics.catalogCount} tone="neutral" />}
              icon={ProhibitIcon}
              onSelect={() => showCatalog([{ id: "status", value: ["inactive"] }])}
            />
            <MetricTile
              variant="status"
              title={t("Template library")}
              value={formatNumber(metrics.templateCount)}
              icon={BookOpenTextIcon}
              onSelect={() => setTab("templates")}
            />
          </div>
        }
      >
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList macroKeys>
            <TabsTrigger value="catalog">{t("Store catalog")}</TabsTrigger>
            <TabsTrigger value="templates">{t("Template library")}</TabsTrigger>
          </TabsList>

          <TabsContent value="catalog">
            {/* No section label here: the tab already names the list. */}
            {catalogServerError && catalog.length > 0 ? <StaleDataNotice /> : null}
            {hasResolvedCatalog && catalog.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="products-services" />}
                title={t("Your catalog is empty")}
                description={t(
                  "Add your first manual item or pull in a template to start building the store catalog.",
                )}
                action={
                  <>
                    <Button variant="outline" onClick={() => setTab("templates")}>
                      <BookOpenTextIcon />
                      {t("Template library")}
                    </Button>
                    <Button onClick={openManualCreateDialog}>
                      <PlusIcon />
                      {t("Add manual item")}
                    </Button>
                  </>
                }
              />
            ) : (
              <DataTable
                table={catalogTableInstance}
                onRowClick={openEditDialog}
                summaryLabel={t("catalog entries")}
                pendingRowIds={remove.pendingRowIds}
              >
                <DataTableToolbar table={catalogTableInstance} />
              </DataTable>
            )}
          </TabsContent>

          <TabsContent value="templates">
            {hasResolvedProductsPage && templates.length === 0 && !hasActiveTemplateFilters ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="products-services" />}
                title={t("No templates available right now")}
                description={t(
                  "The template library is still empty for this organization.",
                )}
              />
            ) : (
              <DataTable
                table={templateTableInstance}
                onRowClick={openCreateDialog}
                summaryLabel={t("templates")}
                loading={!hasResolvedProductsPage}
                emptyContent={t("No templates match your search yet.")}
              >
                {/* Search and the type/sector filters both feed SERVER query args
                    (productQueryArgs), so they can't become plain column filters:
                    the search rides the toolbar's controlled props, and the filters
                    keep their own popover. They still sit where filters always sit:
                    after Search, on the left (the toolbar's `leading` slot). */}
                <DataTableToolbar
                  table={templateTableInstance}
                  searchValue={templateQuery}
                  onSearchChange={setTemplateQuery}
                  searchPlaceholder={t("Search by name, category or code")}
                  leading={
                    <FacetedFilters
                      filters={templateFilterSections}
                      filterValues={templateFilters}
                      onFiltersChange={setTemplateFilters}
                    />
                  }
                />
              </DataTable>
            )}
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <ImportDialog kind={CATALOG_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <CatalogItemDialog
        open={createDialogOpen}
        mode="create"
        template={createMode === "template" ? selectedTemplate : null}
        manualMode={createMode === "manual"}
        onClose={closeCreateDialog}
        // The flow ends where the new row is.
        onSaved={() => setTab("catalog")}
      />

      <CatalogItemDialog
        open={editDialogOpen}
        mode="edit"
        item={editingItem}
        onClose={closeEditDialog}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete catalog item")}
        loadingButtonText={t("Deleting")}
      />
    </>
  );
};

export default ProductsServices;
