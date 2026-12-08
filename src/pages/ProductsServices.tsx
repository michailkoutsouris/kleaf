import { useEffect, useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
} from "@tanstack/react-table";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import {
  DataTableToolbar,
  FacetedFilters,
  type FilterToolbarSection as FilterSection,
  type FilterValues,
} from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { StaleDataNotice } from "@/components/ui/state";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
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
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { SECTION_IDENTITY_ICONS } from "@/lib/section-icons";
import {
  type CatalogItemFormValues,
  type ManualTemplatePayload,
  type ProductServiceItemType,
  type ProductServiceTemplate,
  type StoreCatalogItem,
  createCatalogItem,
  deleteCatalogItem,
  updateCatalogItem,
} from "@/lib/storage";
import { NACE_SECTOR_OPTIONS } from "@/lib/naceSectors";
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
  // A row being switched or deleted steps back at once (DataTable's pending
  // rows); a deleted one stays so until the list is read again without it.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  const setRowPending = (id: string, pending: boolean) =>
    setPendingRowIds((current) => {
      const next = new Set(current);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    item: StoreCatalogItem | null;
  }>({ open: false, item: null });
  const [deleteLoading, setDeleteLoading] = useState(false);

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
        options: NACE_SECTOR_OPTIONS.map((sector) => ({
          value: sector.code,
          label: sector.label,
        })),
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

  const handleCreateSubmit = async (
    values: CatalogItemFormValues & { manualTemplate?: ManualTemplatePayload },
  ) => {
    const templateId =
      createMode === "template" ? selectedTemplate?.id : undefined;
    if (createMode === "template" && !templateId) {
      throw new Error(t("Select a template first."));
    }
    try {
      await createCatalogItem({
        ...values,
        templateId,
        template: selectedTemplate ?? undefined,
        manualTemplate:
          createMode === "manual" ? values.manualTemplate : undefined,
      });
      toast({
        title: t("Catalog item added"),
        description: t("The template is now available in your catalog."),
        actions: [toastLinks.catalog()],
      });
      closeCreateDialog();
      // The flow ends where the new row is.
      setTab("catalog");
    } catch (error) {
      console.error("Failed to create catalog item", error);
      toast({
        title: t("Unable to save catalog item"),
        description: t("Check your input and try again."),
        variant: "destructive",
      });
      throw error instanceof Error
        ? error
        : new Error(t("Unable to save catalog item"));
    }
  };

  const handleEditSubmit = async (
    values: CatalogItemFormValues & { manualTemplate?: ManualTemplatePayload },
  ) => {
    if (!editingItem) {
      throw new Error(t("Select a catalog entry first."));
    }
    try {
      await updateCatalogItem(editingItem.id, values);
      toast({
        title: t("Catalog item updated"),
        description: t("Changes saved successfully."),
        actions: [toastLinks.catalog()],
      });
      closeEditDialog();
    } catch (error) {
      console.error("Failed to update catalog item", error);
      toast({
        title: t("Unable to update item"),
        description: t("Please try again."),
        variant: "destructive",
      });
      throw error instanceof Error
        ? error
        : new Error(t("Unable to update item"));
    }
  };

  const handleToggleActive = async (
    item: StoreCatalogItem,
    nextState: boolean,
  ) => {
    setRowPending(item.id, true);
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
      setRowPending(item.id, false);
    }
  };

  const handleDeleteCatalogItem = (item: StoreCatalogItem) => {
    setDeleteDialog({ open: true, item });
  };

  const closeDeleteDialog = (force = false) => {
    if (deleteLoading && !force) {
      return;
    }
    setDeleteDialog({ open: false, item: null });
  };

  const confirmDeleteCatalogItem = async ({
    cascade,
  }: {
    cascade: boolean;
  }) => {
    if (!deleteDialog.item) {
      return;
    }
    const itemId = deleteDialog.item.id;
    setDeleteLoading(true);
    setRowPending(itemId, true);
    try {
      await deleteCatalogItem(itemId, cascade);
      toast({
        title: t("Catalog item deleted"),
        description: t("The entry has been removed from your catalog."),
        actions: [toastLinks.history()],
      });
      closeDeleteDialog(true);
    } catch (error) {
      setRowPending(itemId, false);
      console.error("Failed to delete catalog item", error);
      const description =
        error instanceof Error && error.message.includes("linked sales")
          ? t(
              "You cannot delete this item because recorded sales still reference it.",
            )
          : error instanceof Error
            ? error.message
            : t("Please try again.");
      toast({
        title: t("Unable to delete catalog item"),
        description,
        variant: "destructive",
      });
    } finally {
      setDeleteLoading(false);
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Code")} />
        ),
        cell: ({ getValue }) => (
          <DataTableCodeText>{String(getValue())}</DataTableCodeText>
        ),
        meta: { label: t("Code") },
      },
      {
        id: "template",
        accessorKey: "templateName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Template")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText className="max-w-[26rem]">
            {row.original.templateName}
          </DataTablePrimaryText>
        ),
        meta: { label: t("Template") },
        enableHiding: false,
      },
      {
        id: "type",
        accessorKey: "itemType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="secondary" icon={null}>
            {t(row.original.itemType)}
          </Badge>
        ),
        enableSorting: false,
        meta: { label: t("Type") },
      },
      {
        id: "sector",
        accessorKey: "sectorLabel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Sector")} />
        ),
        cell: ({ row }) =>
          row.original.sectorLabel ? (
            <DataTableSecondaryText className="max-w-[16rem]">
              {row.original.sectorLabel}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("Sector") },
      },
      {
        id: "vat",
        accessorKey: "vatRate",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("VAT")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableNumericText>{row.original.vatRate}%</DataTableNumericText>
          </div>
        ),
        enableSorting: false,
        meta: { label: t("VAT") },
      },
      {
        id: "unit",
        accessorKey: "unitLabel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Unit")} />
        ),
        cell: ({ row }) => formatUnitLabel(row.original.unitLabel),
        enableSorting: false,
        meta: { label: t("Unit") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <Button
            size="sm"
            variant="outline"
            onClick={() => openCreateDialog(row.original)}
          >
            <PlusIcon className="h-4 w-4" />
            {t("Add")}
          </Button>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });

    return defs;
  }, []);

  const templateTableInstance = useReactTable({
    data: filteredTemplates,
    columns: templateColumns,
    getRowId: (row) => String(row.id),
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const catalogColumns = useMemo<ColumnDef<StoreCatalogItem>[]>(() => {
    const defs: ColumnDef<StoreCatalogItem>[] = [
      {
        id: "name",
        accessorKey: "customName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Name")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText className="max-w-[20rem]">
            {row.original.customName}
          </DataTablePrimaryText>
        ),
        // The toolbar's text filter keeps the previous multi-field search.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "")
            .trim()
            .toLowerCase();
          if (!query) return true;
          const item = row.original;
          return [
            item.id,
            item.customName,
            item.categoryLabel,
            item.categoryCode,
            item.templateName,
          ].some((field) => field?.toLowerCase().includes(query));
        },
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t("Search catalog (name, code, category)..."),
        },
        enableHiding: false,
      },
      {
        // One click away in Columns: the name already identifies the entry.
        id: "code",
        accessorKey: "id",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Code")} />
        ),
        cell: ({ row }) => <DataTableCodeText>{row.original.id}</DataTableCodeText>,
        meta: { label: t("Code") },
      },
      {
        id: "type",
        accessorFn: (item) => item.itemType,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="secondary" icon={null}>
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
        accessorKey: "categoryLabel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Category")} />
        ),
        cell: ({ row }) => {
          const category = [row.original.categoryCode, row.original.categoryLabel]
            .filter(Boolean)
            .join(" · ");
          return category ? (
            <DataTableSecondaryText className="max-w-[14rem]" title={category}>
              {category}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          );
        },
        meta: { label: t("Category") },
      },
      {
        id: "details",
        accessorFn: (item) => getCatalogDetailLabels(item).join(" · "),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Details")} />
        ),
        cell: ({ getValue }) =>
          getValue() ? (
            <DataTableSecondaryText className="max-w-[16rem]">
              {String(getValue())}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("Details") },
      },
      {
        id: "price",
        accessorKey: "defaultPrice",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Price")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatAmount(row.original.defaultPrice)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Price") },
      },
      {
        id: "vat",
        accessorKey: "vatRate",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("VAT")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableNumericText>{row.original.vatRate}%</DataTableNumericText>
          </div>
        ),
        meta: { label: t("VAT") },
      },
      {
        id: "unit",
        accessorKey: "unitLabel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Unit")} />
        ),
        cell: ({ row }) => formatUnitLabel(row.original.unitLabel),
        meta: { label: t("Unit") },
      },
      {
        id: "status",
        accessorFn: (item) => (item.isActive ? "active" : "inactive"),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        // The common status is neutral; the accent is not spent on every row.
        cell: ({ row }) =>
          row.original.isActive ? (
            <Badge variant="outline">{t("Active")}</Badge>
          ) : (
            <Badge variant="secondary">{t("Inactive")}</Badge>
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

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const item = row.original;
        return (
          <DataTableRowActions>
            <DataTableIconActionButton
              onClick={() => handleToggleActive(item, !item.isActive)}
              aria-label={item.isActive ? t("Deactivate item") : t("Activate item")}
            >
              {item.isActive ? (
                <ProhibitIcon className="h-4 w-4" />
              ) : (
                <CheckCircleIcon className="h-4 w-4" />
              )}
            </DataTableIconActionButton>
            <DataTableIconActionButton
              onClick={() => openEditDialog(item)}
              aria-label={t("Edit catalog item")}
            >
              <PencilIcon className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              onClick={() => handleDeleteCatalogItem(item)}
              aria-label={t("Delete item")}
            >
              <TrashIcon className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableRowActions>
        );
      },
      enableSorting: false,
      enableHiding: false,
      size: 112,
    });

    return defs;
  }, [currencyCode]);

  const catalogTableInstance = useReactTable({
    data: catalog,
    columns: catalogColumns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      columnVisibility: { code: false },
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const hasActiveTemplateFilters =
    templateQuery.trim().length > 0 ||
    templateFilters.type.length > 0 ||
    templateFilters.sector.length > 0;

  useSetPageActions(
    <>
      <Button variant="ghost" onClick={() => setImportOpen(true)}>
        <UploadIcon className="h-4 w-4" />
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
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.catalogCount)}</span>}
              chart={
                <Breakdown
                  segments={[
                    { key: "products", label: t("Products"), value: metrics.productCount, display: formatNumber(metrics.productCount), tone: "accent" },
                    { key: "services", label: t("Services"), value: metrics.serviceCount, display: formatNumber(metrics.serviceCount), tone: "muted" },
                  ]}
                />
              }
              icon={ProductsServicesIcon}
              onSelect={() => showCatalog([])}
            />
            <MetricTile
              variant="progress"
              title={t("Only active")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.activeCatalogCount)}</span>}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.activeCatalogCount} total={metrics.catalogCount} tone="success" />}
              icon={CheckCircleIcon}
              onSelect={() => showCatalog([{ id: "status", value: ["active"] }])}
            />
            <MetricTile
              variant="progress"
              title={t("Only inactive")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.inactiveCatalogCount)}</span>}
              unit={ofTotal(formatNumber(metrics.catalogCount))}
              chart={<Meter part={metrics.inactiveCatalogCount} total={metrics.catalogCount} tone="muted" />}
              icon={ProhibitIcon}
              onSelect={() => showCatalog([{ id: "status", value: ["inactive"] }])}
            />
            <MetricTile
              variant="status"
              title={t("Template library")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.templateCount)}</span>}
              icon={BookOpenTextIcon}
              onSelect={() => setTab("templates")}
            />
          </div>
        }
      >
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList macroKeys>
            <TabsTrigger value="catalog">{t("Store catalog")}</TabsTrigger>
            <TabsTrigger value="templates">{t("Template library")}</TabsTrigger>
          </TabsList>

          <TabsContent value="catalog" className="space-y-4">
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
                      <BookOpenTextIcon className="h-4 w-4" />
                      {t("Template library")}
                    </Button>
                    <Button onClick={openManualCreateDialog}>
                      <PlusIcon className="h-4 w-4" />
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
                pendingRowIds={pendingRowIds}
              >
                <DataTableToolbar table={catalogTableInstance} />
              </DataTable>
            )}
          </TabsContent>

          <TabsContent value="templates" className="space-y-4">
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
        onSubmit={handleCreateSubmit}
      />

      <CatalogItemDialog
        open={editDialogOpen}
        mode="edit"
        item={editingItem}
        onClose={closeEditDialog}
        onSubmit={handleEditSubmit}
      />

      <DeleteConfirmDialog
        open={deleteDialog.open}
        entityType="product_service"
        entityId={deleteDialog.item?.id ?? undefined}
        title={t("Delete catalog item")}
        description={t(
          "This permanently removes the entry from your store catalog. This action cannot be undone.",
        )}
        itemName={deleteDialog.item?.customName}
        onConfirm={confirmDeleteCatalogItem}
        onCancel={closeDeleteDialog}
        isLoading={deleteLoading}
        loadingButtonText={t("Deleting")}
      />
    </>
  );
};

export default ProductsServices;
