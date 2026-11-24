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
} from "@tanstack/react-table";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import {
  type FilterValues,
  type FilterSection,
} from "@/components/ui/table-filters";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import {
  DataTableToolbar,
  FacetedFilters,
} from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { MetricTile } from "@/components/ui/metric-tile";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import {
  OPERATION_PAGE_ACCENTS,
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
import { formatUnitLabel } from "@/lib/unit-options";
import {
  Loader2,
  BookOpenText,
  Plus,
  ChevronDown,
  ChevronUp,
  Pencil,
  Trash2,
  CheckCircle2,
  CircleOff,
} from "@/components/ui/phosphor-icons";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";

const TEMPLATE_LIMIT = 2000;
const ProductsServicesIcon = SECTION_IDENTITY_ICONS.productsServices;

type TemplateFilter = "all" | ProductServiceItemType;

type ProductsPageMetrics = {
  catalogCount: number;
  activeCatalogCount: number;
  inactiveCatalogCount: number;
  templateCount: number;
};

const ProductsServices = () => {
  const { toast } = useToast();
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Products & Services");
    document.title = `${appName} - ${pageTitle}`;
  }, []);
  const [templateQuery, setTemplateQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [templateFilters, setTemplateFilters] = useState<FilterValues>({
    type: [],
    sector: [],
  });
  const [templateSectionOpen, setTemplateSectionOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] =
    useState<ProductServiceTemplate | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"template" | "manual">(
    "template",
  );
  const [editingItem, setEditingItem] = useState<StoreCatalogItem | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [rowActionId, setRowActionId] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    item: StoreCatalogItem | null;
  }>({ open: false, item: null });
  const [deleteLoading, setDeleteLoading] = useState(false);

  const currencyFormatter = useMemo(
    () =>
      new Intl.NumberFormat("el-GR", {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [],
  );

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

  const { data: productsData, isPending: templatesInitialLoading } =
    useRpcQuery(api.pageData.getProductsServicesPageData, productQueryArgs, {
      enabled: hasOrganization,
    });
  const hasResolvedProductsPage = productsData !== undefined;

  const {
    data: catalogRows,
    isPending: catalogInitialLoading,
    error: catalogServerError,
  } = useRpcQuery<StoreCatalogItem[]>(
    api.catalog.listCatalogItems,
    catalogListArgs,
    { enabled: hasOrganization },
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
  const catalogLoading = catalogInitialLoading;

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
      activeCatalogCount,
      inactiveCatalogCount,
      templateCount: templates.length,
    };
  }, [
    activeCatalogCount,
    catalog.length,
    inactiveCatalogCount,
    templates.length,
  ]);

  const showTemplateToolbar =
    templates.length > 0 ||
    templateQuery.trim().length > 0 ||
    templateFilters.type.length > 0 ||
    templateFilters.sector.length > 0;

  const showInitialSkeleton =
    hasOrganization && catalogInitialLoading && !hasResolvedCatalog;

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
      });
      // Convex reactivity auto-updates
      closeCreateDialog();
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
      });
      // Convex reactivity auto-updates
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
    setRowActionId(item.id);
    try {
      await updateCatalogItem(item.id, { isActive: nextState });
      toast({
        title: nextState ? t("Item reactivated") : t("Item deactivated"),
        description: nextState
          ? t("The entry is available for new sales.")
          : t("Existing sales keep their link, but new ones cannot use it."),
      });
      // Convex reactivity auto-updates
    } catch (error) {
      console.error("Failed to toggle catalog item", error);
      toast({
        title: t("Unable to change status"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setRowActionId(null);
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
    setDeleteLoading(true);
    setRowActionId(deleteDialog.item.id);
    try {
      await deleteCatalogItem(deleteDialog.item.id, cascade);
      toast({
        title: t("Catalog item deleted"),
        description: t("The entry has been removed from your catalog."),
      });
      // Convex reactivity auto-updates
      closeDeleteDialog(true);
    } catch (error) {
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
      setRowActionId(null);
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
        id: "template",
        accessorKey: "templateName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Template")} />
        ),
        cell: ({ row }) => {
          const template = row.original;
          const templateIdentifier =
            template.categoryCode || template.categoryLabel || t("Not recorded");
          return (
            <DataTableTextStack>
              <div className="flex min-w-0 items-center gap-2">
                <DataTableCodeText className="shrink-0">
                  {templateIdentifier}
                </DataTableCodeText>
                <DataTablePrimaryText>
                  {template.templateName}
                </DataTablePrimaryText>
              </div>
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="outline" className="shrink-0 tracking-wide">
                  {t(template.itemType)}
                </Badge>
                {template.sectorLabel ? (
                  <DataTableSecondaryText className="min-w-0 flex-1">
                    {template.sectorLabel}
                  </DataTableSecondaryText>
                ) : null}
              </div>
            </DataTableTextStack>
          );
        },
        meta: { label: t("Template") },
        enableHiding: false,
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

    if (canEdit) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => openCreateDialog(row.original)}
            >
              <Plus className="h-4 w-4" />
              {t("Add")}
            </Button>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      });
    }

    return defs;
  }, [canEdit]);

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
          <DataTableTextStack>
            <DataTablePrimaryText>
              {row.original.customName}
            </DataTablePrimaryText>
            <DataTableCodeText>{row.original.id}</DataTableCodeText>
          </DataTableTextStack>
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
        id: "details",
        accessorKey: "categoryLabel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Details")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const detailLabels = getCatalogDetailLabels(item);
          return (
            <DataTableTextStack>
              {detailLabels.length > 0 ? (
                <DataTablePrimaryText>
                  {detailLabels.join(" · ")}
                </DataTablePrimaryText>
              ) : null}
              <DataTableSecondaryText>
                {item.categoryCode} · {item.categoryLabel}
              </DataTableSecondaryText>
            </DataTableTextStack>
          );
        },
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
              {currencyFormatter.format(row.original.defaultPrice)}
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
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-3">
              {canEdit ? (
                <Switch
                  checked={item.isActive}
                  disabled={rowActionId === item.id}
                  onCheckedChange={(checked) =>
                    handleToggleActive(item, checked)
                  }
                />
              ) : null}
              {rowActionId === item.id ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : (
                <Badge variant={item.isActive ? "success" : "secondary"}>
                  {item.isActive
                    ? t("Catalog active badge")
                    : t("Catalog inactive badge")}
                </Badge>
              )}
            </div>
          );
        },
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
      {
        // Filter-only column (product/service/bundle) — hidden via
        // initialState.columnVisibility, surfaced through the toolbar.
        id: "type",
        accessorFn: (item) => item.itemType,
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
        enableHiding: false,
      },
    ];

    if (canEdit) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <DataTableIconActionButton
              onClick={() => openEditDialog(row.original)}
              disabled={rowActionId === row.original.id}
              aria-label={t("Edit catalog item")}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              onClick={() => handleDeleteCatalogItem(row.original)}
              disabled={rowActionId === row.original.id}
              aria-label={t("Delete item")}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      });
    }

    return defs;
  }, [canEdit, rowActionId, currencyFormatter]);

  const catalogTableInstance = useReactTable({
    data: catalog,
    columns: catalogColumns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      columnVisibility: { type: false },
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

  const templateTable = () => {
    if (!hasResolvedProductsPage) {
      return (
        <div className="grid gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      );
    }

    if (!templates.length) {
      const hasActiveTemplateFilters =
        templateQuery.trim().length > 0 ||
        templateFilters.type.length > 0 ||
        templateFilters.sector.length > 0;

      return (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              density={hasActiveTemplateFilters ? "compact" : "default"}
              className={
                hasActiveTemplateFilters ? "bg-secondary/25 py-8" : undefined
              }
              icon={<StaticModuleIcon module="products-services" className="h-10 w-10" />}
              title={
                hasActiveTemplateFilters
                  ? t("No templates match your search yet.")
                  : t("No templates available right now")
              }
              description={
                hasActiveTemplateFilters
                  ? t(
                      "Try adjusting your search or filters to broaden the results.",
                    )
                  : t(
                      "The template library is still empty for this organization.",
                    )
              }
            />
          </CardContent>
        </Card>
      );
    }

    return (
      <DataTable table={templateTableInstance} summaryLabel={t("templates")}>
        {showTemplateToolbar ? (
          /* Search and the type/sector filters both feed SERVER query args
             (productQueryArgs), so they can't become plain column filters:
             the search rides the toolbar's controlled props, and the filters
             keep their own popover, sitting in the right-hand control
             cluster beside Columns. */
          <DataTableToolbar
            table={templateTableInstance}
            searchValue={templateQuery}
            onSearchChange={setTemplateQuery}
            searchPlaceholder={t("Search by name, category or code")}
          >
            <FacetedFilters
              filters={templateFilterSections}
              filterValues={templateFilters}
              onFiltersChange={setTemplateFilters}
            />
          </DataTableToolbar>
        ) : null}
      </DataTable>
    );
  };

  const catalogTable = () => {
    if (!hasResolvedCatalog && catalogLoading) {
      return (
        <div className="grid gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      );
    }

    if (!catalog.length) {
      return (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={<StaticModuleIcon module="products-services" className="h-10 w-10" />}
              title={t("Your catalog is empty")}
              description={t(
                "Add your first manual item or pull in a template to start building the store catalog.",
              )}
              action={
                canEdit ? (
                  <Button onClick={openManualCreateDialog}>
                    <Plus className="h-4 w-4" />
                    {t("Add manual item")}
                  </Button>
                ) : null
              }
            />
          </CardContent>
        </Card>
      );
    }

    return (
      <DataTable table={catalogTableInstance} summaryLabel={t("catalog entries")}>
        <DataTableToolbar table={catalogTableInstance} />
      </DataTable>
    );
  };

  useSetPageActions(
    hasOrganization && canEdit ? (
      <>
        <Button onClick={openManualCreateDialog}>
          <AnimatedAddIcon />
          {t("Add manual item")}
        </Button>
      </>
    ) : null,
  );

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.productsServices}
        kicker={t("Catalog and template management")}
        title={t("Products & Services")}
        description={t(
          "Browse official template references, then curate your own catalog for fast POS entry.",
        )}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to unlock the template library and your store catalog.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Store catalog")}
              value={
                <span className="font-mono tabular-nums">{metrics.catalogCount}</span>
              }
              icon={ProductsServicesIcon}
            />
            <MetricTile
              title={t("Only active")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.activeCatalogCount}
                </span>
              }
              icon={CheckCircle2}
            />
            <MetricTile
              title={t("Only inactive")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.inactiveCatalogCount}
                </span>
              }
              icon={CircleOff}
            />
            <MetricTile
              title={t("Template library")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.templateCount}
                </span>
              }
              icon={BookOpenText}
            />
          </div>
        }
      >
        {hasOrganization ? (
          <Collapsible
            open={templateSectionOpen}
            onOpenChange={setTemplateSectionOpen}
          >
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <BookOpenText className="h-5 w-5 text-primary" />
                    {t("Template library")}
                  </CardTitle>
                  <CardDescription className="font-body">
                    {t(
                      "Search Greek government templates and add them to your catalog.",
                    )}
                  </CardDescription>
                </div>
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    className="w-full justify-center px-0 sm:w-[var(--control-h)] sm:min-w-[var(--control-h)] sm:shrink-0"
                    aria-label={
                      templateSectionOpen
                        ? t("Collapse template library")
                        : t("Expand template library")
                    }
                  >
                    {templateSectionOpen ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </Button>
                </CollapsibleTrigger>
              </CardHeader>
              <CollapsibleContent asChild>
                <CardContent className="space-y-4">
                  {templateTable()}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        ) : null}

        {hasOrganization ? (
          <section className="space-y-4 section-change">
            <div>
              <h2 className="text-2xl font-heading font-semibold">
                {t("Store catalog")}
              </h2>
            </div>
            {catalogServerError && catalog.length > 0 ? (
              <p className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
                {t("Showing local catalog data while sync retries.")}
              </p>
            ) : null}
            {catalogTable()}
          </section>
        ) : null}
      </ServicePageShell>

      {hasOrganization && canEdit ? (
        <CatalogItemDialog
          open={createDialogOpen}
          mode="create"
          template={createMode === "template" ? selectedTemplate : null}
          manualMode={createMode === "manual"}
          onClose={closeCreateDialog}
          onSubmit={handleCreateSubmit}
        />
      ) : null}

      {hasOrganization && canEdit ? (
        <CatalogItemDialog
          open={editDialogOpen}
          mode="edit"
          item={editingItem}
          onClose={closeEditDialog}
          onSubmit={handleEditSubmit}
        />
      ) : null}

      {hasOrganization && canEdit ? (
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
          confirmButtonText={t("Delete")}
          loadingButtonText={t("Deleting")}
        />
      ) : null}
    </>
  );
};

export default ProductsServices;
