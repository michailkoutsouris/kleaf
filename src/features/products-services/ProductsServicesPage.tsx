import { keepPreviousData } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { countBy } from "@/lib/vocabulary";
import type { CatalogItemType } from "@/shared/vocabularies";
import type { ColumnDef } from "@tanstack/react-table";
import { useTileFilters, type TileFilters } from "@/components/ui/data-table/tile-filters";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { TEMPLATE_LIST_MAX } from "@/shared/field-limits";
import { isEnumValue } from "@/shared/vocabulary";
import { CATALOG_ITEM_TYPES } from "@/shared/vocabularies";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { Button } from "@/components/ui/button";
import { VocabularyBadge } from "@/components/ui/badge";
import { ACTIVE_STATUS, activeStatusOf } from "@/lib/vocabulary";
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
import { ZeroState } from "@/components/ui/state";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { BulkChangeButton } from "@/components/BulkChangeDialog";
import { rowActionsColumn, selectColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { CatalogBulkDialog } from "./CatalogBulkDialog";
import CatalogItemDialog from "./CatalogItemDialog";
import { ImportDialog } from "@/components/import/ImportDialog";
import { CATALOG_IMPORT } from "./catalog-import";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { useRowDelete } from "@/hooks/use-row-delete";
import {
  ServicePageShell,
} from "@/components/ServicePageShell";
import { MODULES, useModuleTab } from "@/lib/modules";
import { type ProductServiceTemplate, type StoreCatalogItem, deleteCatalogItem, updateCatalogItem } from "./catalog-storage";
import { NACE_SECTOR } from "./naceSectors";
import { formatNumber, formatTaxRate, useDisplayMemo } from "@/lib/formats";
import { formatUnitLabel } from "@/lib/unit-options";
import { BookOpenTextIcon, PlusIcon, PencilIcon, TrashIcon, CheckCircleIcon, ProhibitIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { taxGroupRate } from "@/shared/tax-engine";
import { CATALOG_ITEM_TYPE } from "./catalog-ui";
import { errorToast } from "@/lib/errors";
import { RECORD_WORDING } from "@/lib/record-wording";
import { SEARCH_FIELDS } from "@/shared/search";
import { FIELD_LABELS } from "@/shared/field-labels";

const TabsContent = moduleTabPanel("products-services");

const ProductsServicesIcon = MODULES["products-services"].icon;

/** The filters a metric tile opens the catalog table with (useTileFilters). */
const CATALOG_FILTERS = {
  active: [{ id: "status", value: ["active"] }],
  inactive: [{ id: "status", value: ["inactive"] }],
} satisfies Record<string, TileFilters>;


type ProductsPageMetrics = {
  catalogCount: number;
  typeCounts: Partial<Record<CatalogItemType, number>>;
  activeCatalogCount: number;
  inactiveCatalogCount: number;
  templateCount: number;
};

const ProductsServicesPage = () => {

  const [templateQuery, setTemplateQuery] = useState("");
  const deferredQuery = useDeferredValue(templateQuery);
  const [templateFilters, setTemplateFilters] = useState<FilterValues>({
    type: [],
    sector: [],
  });
  const [, setTab] = useModuleTab("products-services");
  // The one catalog-item dialog: an item to edit, a template to add, or neither for a hand-typed item.
  const catalogDialog = useDialogTarget<{ item?: StoreCatalogItem; template?: ProductServiceTemplate }>();
  const [importOpen, setImportOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const { formatAmount } = useBusinessCurrency();
  const { settings: taxSettings } = useTaxSettings();

  const templateFilterSections: FilterSection[] = useDisplayMemo(
    () => [
      {
        key: "type",
        title: t("Type"),
        // A starter template is a product or a service, never a bundle.
        options: CATALOG_ITEM_TYPE.options().filter((option) => option.value !== "bundle"),
      },
      {
        key: "sector",
        title: t("Sector"),
        options: NACE_SECTOR.options(),
      },
    ],
    [],
  );

  const productQueryArgs = useMemo(() => {
    const types = templateFilters.type.filter((value) => isEnumValue(CATALOG_ITEM_TYPES, value));
    return {
      query: deferredQuery.trim() || undefined,
      // The server filters by every chosen type and sector.
      type: types.length > 0 ? types : undefined,
      sector: templateFilters.sector.length > 0 ? templateFilters.sector : undefined,
      limit: TEMPLATE_LIST_MAX,
    };
  }, [templateFilters, deferredQuery]);

  // The rows found last stay up while the next search or filter is read.
  const { data: templateRows } = useRpcQuery(
    api.catalog.listTemplates,
    productQueryArgs,
    { placeholderData: keepPreviousData },
  );
  const hasResolvedProductsPage = templateRows !== undefined;

  const catalogRead = useRpcQuery(api.catalog.listCatalogItems);
  const { data: catalogRows } = catalogRead;
  const catalog = useMemo(() => catalogRows ?? [], [catalogRows]);
  const hasResolvedCatalog = catalogRows !== undefined;
  const remove = useRowDelete<StoreCatalogItem>(
    catalog,
    (item, options) => deleteCatalogItem(item.id, options),
    { kind: "product_service", rowId: (item) => item.id, name: (item) => item.customName },
  );
  const askDelete = remove.ask;

  // Stable reference per query result — the table's data identity drives
  // TanStack Table's auto-reset behavior.
  const templates = useMemo(
    () => templateRows ?? [],
    [templateRows],
  );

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
      typeCounts: countBy(catalog, (item) => item.itemType),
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

  const { openEdit: openCatalogDialog } = catalogDialog;
  const openCreateDialog = useCallback(
    (template: ProductServiceTemplate) => openCatalogDialog({ template }),
    [openCatalogDialog],
  );
  const openEditDialog = useCallback((item: StoreCatalogItem) => openCatalogDialog({ item }), [openCatalogDialog]);

  const handleToggleActive = async (
    item: StoreCatalogItem,
    nextState: boolean,
  ) => {
    setTogglingId(item.id);
    try {
      await updateCatalogItem(item, { isActive: nextState });
      toast({
        title: nextState ? t("Item reactivated") : t("Item deactivated"),
        description: nextState
          ? t("The entry is available for new sales.")
          : t("Existing sales keep their link, but new ones cannot use it."),
          actions: [toastLinks.catalog()],
      });
    } catch (error) {
      errorToast(t("Unable to change status"), error);
    } finally {
      setTogglingId(null);
    }
  };

  const getCatalogDetailLabels = (item: StoreCatalogItem) => {
    const suppliers = item.supplierCount || 0;
    const components = item.componentCount || 0;
    const bundle = item.compositionType === "bundle";
    return [
      item.compositionType === "inventory_components" ? t("Made in house") : null,
      item.compositionType === "linked_inventory" ? t("From stock") : null,
      suppliers > 0 ? t("{{count}} suppliers", { count: suppliers }) : null,
      components > 0 ? t(bundle ? "{{count}} bundle items" : "{{count}} components", { count: components }) : null,
    ].filter((label): label is string => Boolean(label));
  };

  const templateColumns = useDisplayMemo<ColumnDef<ProductServiceTemplate>[]>(() => {
    const defs: ColumnDef<ProductServiceTemplate>[] = [
      {
        id: "code",
        accessorFn: (template) =>
          template.categoryCode || template.categoryLabel || "—",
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
          <VocabularyBadge vocabulary={CATALOG_ITEM_TYPE} value={row.original.itemType} />
        ),
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "sector",
        // The section's name in the person's language, as the Sector filter reads it.
        accessorFn: (template) => NACE_SECTOR.label(template.sectorCode),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Sector"), truncate: true },
      },
      {
        id: "vat",
        accessorFn: () => taxGroupRate(taxSettings),
        cell: ({ getValue }) => (
          <DataTableNumericText>{formatTaxRate(getValue<number>())}</DataTableNumericText>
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
      rowActionsColumn<ProductServiceTemplate>(
        (row) => (
          <>
            <IconActionButton aria-label={t("Add")} onClick={() => openCreateDialog(row)}>
              <PlusIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 1 },
      ),
    ];

    return defs;
  }, [openCreateDialog, taxSettings]);

  const templateTableInstance = useDataTable({
    data: templates,
    columns: templateColumns,
    getRowId: (row) => String(row.id),
  });

  const catalogColumns = useDisplayMemo<ColumnDef<StoreCatalogItem>[]>(() => {
    const defs: ColumnDef<StoreCatalogItem>[] = [
      selectColumn<StoreCatalogItem>((item) => item.customName),
      {
        id: "name",
        accessorKey: "customName",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.customName}</DataTablePrimaryText>,
        sortingFn: (a, b) => a.original.customName.localeCompare(b.original.customName),
        meta: {
          label: t("Name"),
          truncate: true,
          variant: "text",
          placeholder: t(RECORD_WORDING.product_service.search),
          search: SEARCH_FIELDS.catalogItem,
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
          <VocabularyBadge vocabulary={CATALOG_ITEM_TYPE} value={row.original.itemType} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: CATALOG_ITEM_TYPE.options(),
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
        meta: { label: t(FIELD_LABELS.sellingPrice), align: "right", money: true },
      },
      {
        id: "vat",
        accessorFn: (item) => taxGroupRate(taxSettings, item.taxGroupId),
        cell: ({ getValue }) => (
          <DataTableNumericText>{formatTaxRate(getValue<number>())}</DataTableNumericText>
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
        accessorFn: (item) => activeStatusOf(item.isActive),
        cell: ({ row }) => (
          <VocabularyBadge vocabulary={ACTIVE_STATUS} value={activeStatusOf(row.original.isActive)} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: ACTIVE_STATUS.options(),
        },
      },
      rowActionsColumn<StoreCatalogItem>(
        (item) => (
          <>
            <IconActionButton
              onClick={() => handleToggleActive(item, !item.isActive)}
              loading={togglingId === item.id}
              aria-label={item.isActive ? t("Deactivate item") : t("Activate item")}
            >
              {item.isActive ? <ProhibitIcon /> : <CheckCircleIcon />}
            </IconActionButton>
            <IconActionButton onClick={() => openEditDialog(item)} aria-label={t(RECORD_WORDING.product_service.edit)}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" onClick={() => askDelete(item)} aria-label={t(RECORD_WORDING.product_service.delete)}>
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    ];

    return defs;
  }, [togglingId, formatAmount, askDelete, openEditDialog, taxSettings]);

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
      <AddRecordButton kind="product_service" onClick={catalogDialog.openNew} />
    </>,
  );

  // DESIGN.md, "List page", on a page with two lists: the store catalog
  // first, the template library it is filled from second. Each state has one
  // home: the shell draws loading and a failed first load, a zero state invites
  // the first record, and each table owns its "no match" line.
  // A tile opens the catalog tab with the filters it stands for.
  const tiles = useTileFilters(setTab);

  return (
    <>
      <ServicePageShell
        module="products-services"
        reads={[catalogRead]}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("Store catalog")}
              value={formatNumber(metrics.catalogCount)}
              chart={
                <Breakdown vocabulary={CATALOG_ITEM_TYPE} counts={metrics.typeCounts} format={formatNumber} />
              }
              icon={ProductsServicesIcon}
              onSelect={() => tiles.show([], "catalog")}
            />
            <MetricTile
              variant="progress"
              title={ACTIVE_STATUS.label("active")}
              value={formatNumber(metrics.activeCatalogCount)}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.activeCatalogCount} total={metrics.catalogCount} tone="success" />}
              icon={CheckCircleIcon}
              onSelect={() => tiles.show(CATALOG_FILTERS.active, "catalog")}
            />
            <MetricTile
              variant="progress"
              title={ACTIVE_STATUS.label("inactive")}
              value={formatNumber(metrics.inactiveCatalogCount)}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.inactiveCatalogCount} total={metrics.catalogCount} tone="neutral" />}
              icon={ProhibitIcon}
              onSelect={() => tiles.show(CATALOG_FILTERS.inactive, "catalog")}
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
        <ModuleTabs module="products-services">

          <TabsContent value="catalog">
            {/* No section label here: the tab already names the list. */}
            {hasResolvedCatalog && catalog.length === 0 ? (
              <ZeroState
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
                    <AddRecordButton kind="product_service" onClick={catalogDialog.openNew} />
                  </>
                }
              />
            ) : (
              <DataTable
                table={catalogTableInstance}
                filterRequest={tiles.requested("catalog")}
                onRowClick={openEditDialog}
                pendingRowIds={remove.pendingRowIds}
              >
                <DataTableToolbar table={catalogTableInstance} exportName="catalog">
                  <BulkChangeButton table={catalogTableInstance} dialog={CatalogBulkDialog} />
                </DataTableToolbar>
              </DataTable>
            )}
          </TabsContent>

          <TabsContent value="templates">
            {hasResolvedProductsPage && templates.length === 0 && !hasActiveTemplateFilters ? (
              <ZeroState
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
                  exportName="catalog-templates"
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
        </ModuleTabs>
      </ServicePageShell>

      <ImportDialog definition={CATALOG_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <CatalogItemDialog
        open={catalogDialog.open}
        item={catalogDialog.record?.item}
        template={catalogDialog.record?.template}
        onClose={catalogDialog.close}
        // A new item's flow ends where its row is.
        onSaved={() => !catalogDialog.record?.item && setTab("catalog")}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.product_service.delete)}
      />
    </>
  );
};

export default ProductsServicesPage;
