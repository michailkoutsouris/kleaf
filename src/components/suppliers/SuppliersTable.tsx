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
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpDown,
  ClipboardList,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Pencil,
  Rows3,
  Trash2,
} from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import { SupplierOrderHistoryDialog } from "@/components/suppliers/SupplierOrderHistoryDialog";
import {
  SupplierRating,
  SupplierTypeBadge,
  getSupplierContactItems,
  getSupplierInitials,
  getSupplierTypeMeta,
} from "@/components/suppliers/supplier-ui";
import { useToast } from "@/hooks/use-toast";
import { useDeferredSearch } from "@/hooks/useDeferredSearch";
import { t, getLanguage } from "@/lib/i18n";
import {
  markInteractionStart,
  markInteractionEndSoon,
  measureAsync,
} from "@/lib/performanceMarks";
import {
  deleteInventorySupplier,
  type InventorySupplier,
  type PurchaseOrder,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { formatCountryDisplayName } from "@/shared/country";
import {
  formatPhoneDisplayValue,
  normalizePhoneSearchToken,
} from "@/shared/phone";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import {
  DataTableDisplayPanel,
  DataTableToolbar,
} from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { Switch } from "@/components/ui/switch";
import {
  DataTablePagination,
  DEFAULT_DATA_TABLE_PAGE_SIZE,
} from "@/components/ui/data-table-pagination";

interface SuppliersTableProps {
  suppliers: InventorySupplier[];
  orders?: PurchaseOrder[];
  onEdit: (supplier: InventorySupplier) => void;
  onUpdate: () => void;
  canManage?: boolean;
}

type SortField = "name" | "id" | "supplierType" | "rating" | "openOrderCount";
type SortOrder = "asc" | "desc";
type ViewMode = "cards" | "table";
type CardDisplayMode = "expanded" | "compact";

const SUPPLIER_CARD_DISPLAY_KEY = "korvin_suppliers_card_display";
const LG_BREAKPOINT = 1024;
const XXL_BREAKPOINT = 1536;

type FilterOption = { value: string; label: string };

const getInitialCardDisplayMode = (): CardDisplayMode => {
  if (typeof window === "undefined") {
    return "compact";
  }

  const storedValue = window.localStorage.getItem(SUPPLIER_CARD_DISPLAY_KEY);

  return storedValue === "expanded" ? "expanded" : "compact";
};

const getSupplierCardColumnCount = () => {
  if (typeof window === "undefined") {
    return 1;
  }

  if (window.innerWidth >= XXL_BREAKPOINT) {
    return 3;
  }

  if (window.innerWidth >= LG_BREAKPOINT) {
    return 2;
  }

  return 1;
};

const SuppliersTable = ({
  suppliers,
  orders = [],
  onEdit,
  onUpdate,
  canManage = true,
}: SuppliersTableProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const supplierSearch = useDeferredSearch();
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_DATA_TABLE_PAGE_SIZE);
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [cardDisplayMode, setCardDisplayMode] = useState<CardDisplayMode>(
    getInitialCardDisplayMode,
  );
  const [cardColumnCount, setCardColumnCount] = useState(
    getSupplierCardColumnCount,
  );
  const [expandedSupplierIds, setExpandedSupplierIds] = useState<string[]>([]);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    supplierId: string | null;
    supplierName: string | null;
  }>({ open: false, supplierId: null, supplierName: null });
  const [isDeleting, setIsDeleting] = useState(false);
  const [historySupplier, setHistorySupplier] =
    useState<InventorySupplier | null>(null);

  const typeFilterOptions = useMemo<FilterOption[]>(
    () => [
      { value: "manufacturer", label: t("Manufacturer") },
      { value: "distributor", label: t("Distributor") },
      { value: "wholesaler", label: t("Wholesaler") },
      { value: "retailer", label: t("Retailer") },
      { value: "service_provider", label: t("Service Provider") },
      { value: "other", label: t("Other") },
    ],
    [],
  );
  const ratingFilterOptions = useMemo<FilterOption[]>(
    () => [
      { value: "5", label: `5 ${t("Stars")}` },
      { value: "4", label: `4+ ${t("Stars")}` },
      { value: "3", label: `3+ ${t("Stars")}` },
      { value: "2", label: `2+ ${t("Stars")}` },
      { value: "1", label: `1+ ${t("Stars")}` },
      { value: "0", label: t("No Rating") },
    ],
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(SUPPLIER_CARD_DISPLAY_KEY, cardDisplayMode);
  }, [cardDisplayMode]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleResize = () => {
      setCardColumnCount(getSupplierCardColumnCount());
    };

    handleResize();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const filteredSuppliers = useMemo(() => {
    const normalizedSearchPhone = normalizePhoneSearchToken(
      supplierSearch.deferredValue,
    );

    return suppliers.filter((supplier) => {
      const matchesSearch =
        supplierSearch.normalizedValue === "" ||
        supplier.name.toLowerCase().includes(supplierSearch.normalizedValue) ||
        supplier.id.toLowerCase().includes(supplierSearch.normalizedValue) ||
        supplier.legalName
          ?.toLowerCase()
          .includes(supplierSearch.normalizedValue) ||
        supplier.email?.toLowerCase().includes(supplierSearch.normalizedValue) ||
        supplier.taxId
          ?.toLowerCase()
          .includes(supplierSearch.normalizedValue) ||
        supplier.phone?.includes(supplierSearch.deferredValue) ||
        (normalizedSearchPhone !== "" &&
          normalizePhoneSearchToken(supplier.phone).includes(
            normalizedSearchPhone,
          ));

      // Type/rating live exclusively on the table's faceted column filters
      // now — both views read the table's filtered rows.
      return matchesSearch;
    });
  }, [
    supplierSearch.deferredValue,
    supplierSearch.normalizedValue,
    suppliers,
  ]);

  const sortedSuppliers = useMemo(() => {
    return [...filteredSuppliers].sort((a, b) => {
      let aValue = a[sortField] as string | number | null | undefined;
      let bValue = b[sortField] as string | number | null | undefined;

      if (aValue === null || aValue === undefined) return 1;
      if (bValue === null || bValue === undefined) return -1;

      if (typeof aValue === "string") aValue = aValue.toLowerCase();
      if (typeof bValue === "string") bValue = bValue.toLowerCase();

      if (aValue < bValue) return sortOrder === "asc" ? -1 : 1;
      if (aValue > bValue) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredSuppliers, sortField, sortOrder]);

  const handleSearchChange = (value: string) => {
    markInteractionStart("suppliers.search");
    supplierSearch.setValue(value);
    markInteractionEndSoon("suppliers.search");
  };

  const handleDelete = (supplier: InventorySupplier) => {
    setDeleteDialog({
      open: true,
      supplierId: supplier.id,
      supplierName: supplier.name,
    });
  };

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    if (!deleteDialog.supplierId) return;

    setIsDeleting(true);
    try {
      await measureAsync("suppliers.delete", () =>
        deleteInventorySupplier(deleteDialog.supplierId!, cascade),
      );
      toast({
        title: t("Changes saved"),
        description: t("Supplier deleted successfully"),
      });
      onUpdate();
    } catch {
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete supplier"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setDeleteDialog({ open: false, supplierId: null, supplierName: null });
    }
  };

  const sortOptions: Array<{ field: SortField; label: string }> = [
    { field: "name", label: t("Supplier") },
    { field: "id", label: t("Code") },
    { field: "supplierType", label: t("Type") },
    { field: "rating", label: t("Rating") },
    { field: "openOrderCount", label: t("Open Orders") },
  ];

  const sortControls = (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between px-2 pt-2 pb-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground">
            {t("Sort by")}
          </p>
        </div>
        <RadioGroup
          value={sortField}
          onValueChange={(value) => setSortField(value as SortField)}
          className="gap-1"
        >
          {sortOptions.map((option) => (
            <label
              key={option.field}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-fast hover:bg-secondary/60",
                sortField === option.field
                  ? "text-foreground"
                  : "text-muted-foreground",
              )}
            >
              <RadioGroupItem value={option.field} />
              <span className="leading-snug">{option.label}</span>
            </label>
          ))}
        </RadioGroup>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between px-2 pt-2 pb-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground">
            {t("Sort direction")}
          </p>
        </div>
        <RadioGroup
          value={sortOrder}
          onValueChange={(value) => setSortOrder(value as SortOrder)}
          className="gap-1"
        >
          {[
            { value: "asc", label: t("Ascending") },
            { value: "desc", label: t("Descending") },
          ].map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-fast hover:bg-secondary/60",
                sortOrder === option.value
                  ? "text-foreground"
                  : "text-muted-foreground",
              )}
            >
              <RadioGroupItem value={option.value} />
              <span className="leading-snug">{option.label}</span>
            </label>
          ))}
        </RadioGroup>
      </div>
    </div>
  );

  const tableColumns = useMemo<ColumnDef<InventorySupplier>[]>(() => {
    const defs: ColumnDef<InventorySupplier>[] = [
      {
        id: "code",
        accessorFn: (supplier) => supplier.id,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Code")} />
        ),
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {row.original.id}
          </DataTableCodeText>
        ),
        meta: { label: t("Code") },
      },
      {
        id: "supplier",
        accessorFn: (supplier) => supplier.name,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Supplier")} />
        ),
        cell: ({ row }) => {
          const supplier = row.original;
          const supplierCountry = formatCountryDisplayName(
            supplier.country,
            getLanguage() === "el" ? "el" : "en",
          );
          const typeMeta = getSupplierTypeMeta(supplier.supplierType);
          return (
            <div className="flex min-w-0 items-center gap-3">
              <Avatar className="h-8 w-8 rounded-md border border-border bg-secondary text-muted-foreground">
                <LocalAvatarImage
                  kind="supplier"
                  id={supplier.id}
                  src={supplier.avatarUrl}
                  alt={supplier.name}
                  className="object-cover"
                />
                <AvatarFallback className="rounded-md bg-secondary text-[0.68rem] font-semibold">
                  {supplier.avatarUrl ? (
                    getSupplierInitials(supplier)
                  ) : (
                    <typeMeta.icon className="h-4 w-4" />
                  )}
                </AvatarFallback>
              </Avatar>
              <DataTableTextStack className="min-w-0">
                <DataTablePrimaryText>
                  {supplier.name}
                </DataTablePrimaryText>
                {supplier.legalName && supplier.legalName !== supplier.name ? (
                  <DataTableSecondaryText>{supplier.legalName}</DataTableSecondaryText>
                ) : null}
                {supplier.city ? (
                  <DataTableSecondaryText>
                    {supplier.city}
                    {supplierCountry && `, ${supplierCountry}`}
                  </DataTableSecondaryText>
                ) : null}
              </DataTableTextStack>
            </div>
          );
        },
        enableHiding: false,
        meta: { label: t("Supplier") },
      },
      {
        id: "type",
        accessorFn: (supplier) => supplier.supplierType,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <SupplierTypeBadge type={row.original.supplierType} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: typeFilterOptions,
        },
      },
      {
        id: "contact",
        accessorFn: (supplier) => `${supplier.email ?? ""} ${supplier.phone ?? ""}`,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Contact")} />
        ),
        cell: ({ row }) => {
          const supplier = row.original;
          return (
            <DataTableTextStack className="text-sm">
              {supplier.email ? (
                <DataTableSecondaryText>{supplier.email}</DataTableSecondaryText>
              ) : null}
              {supplier.phone ? (
                <DataTableSecondaryText>
                  {formatPhoneDisplayValue(supplier.phone) || supplier.phone}
                </DataTableSecondaryText>
              ) : null}
              {!supplier.email && !supplier.phone ? (
                <DataTablePlaceholder>-</DataTablePlaceholder>
              ) : null}
            </DataTableTextStack>
          );
        },
        meta: { label: t("Contact") },
      },
      {
        id: "openOrders",
        accessorFn: (supplier) => Number(supplier.openOrderCount ?? 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Open Orders")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableNumericText>
              {Number(row.original.openOrderCount ?? 0)}
            </DataTableNumericText>
          </div>
        ),
        meta: { label: t("Open Orders") },
      },
      {
        id: "rating",
        accessorFn: (supplier) => Number(supplier.rating ?? 0),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Rating")} />
        ),
        cell: ({ row }) => <SupplierRating rating={row.original.rating} />,
        filterFn: (row, columnId, value) => {
          const selected = (value ?? []) as string[];
          if (selected.length === 0) return true;
          const rating = row.getValue<number>(columnId);
          return selected.some((selectedRating) =>
            selectedRating === "0"
              ? rating === 0
              : rating >= Number(selectedRating),
          );
        },
        meta: {
          label: t("Rating"),
          variant: "multiSelect",
          options: ratingFilterOptions,
        },
      },
    ];

    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const supplier = row.original;
          return (
            <div
              className="flex items-center justify-end gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <DataTableIconActionButton
                onClick={() => setHistorySupplier(supplier)}
                title={t("Orders")}
                aria-label={t("Orders")}
              >
                <ClipboardList className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                onClick={() => onEdit(supplier)}
                title={t("Edit supplier")}
                aria-label={t("Edit supplier")}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                onClick={() => handleDelete(supplier)}
                title={t("Delete supplier")}
                aria-label={t("Delete supplier")}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 132,
      });
    }
    return defs;
  }, [canManage, onEdit]);

  const supplierTable = useReactTable({
    data: sortedSuppliers,
    columns: tableColumns,
    getRowId: (row) => row.id,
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

  // Both views share the table's state: the card grid reads the SAME
  // filtered rows (external search via data + faceted column filters),
  // then applies its own card sort order and pagination.
  const columnFilters = supplierTable.getState().columnFilters;
  const cardSuppliers = supplierTable
    .getFilteredRowModel()
    .rows.map((row) => row.original);

  const pagedSuppliers = cardSuppliers.slice(
    (page - 1) * pageSize,
    (page - 1) * pageSize + pageSize,
  );

  useEffect(() => {
    setPage(1);
  }, [columnFilters, supplierSearch.normalizedValue, sortField, sortOrder]);

  const supplierCardColumns = (() => {
    const columns = Array.from(
      { length: cardColumnCount },
      () => [] as InventorySupplier[],
    );
    pagedSuppliers.forEach((supplier, index) => {
      columns[index % cardColumnCount].push(supplier);
    });
    return columns.filter((column) => column.length > 0);
  })();

  const historyOrders = useMemo(() => {
    if (!historySupplier) {
      return [];
    }

    return orders.filter(
      (order) => String(order.supplierId) === String(historySupplier.id),
    );
  }, [historySupplier, orders]);

  const cardDisplayControls = (
    <label className="flex items-start justify-between gap-3 rounded-md border border-border/60 bg-secondary/20 px-3 py-3">
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium text-foreground">
          {t("Always show full cards")}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("Turn off to keep cards compact until you open more details.")}
        </p>
      </div>
      <Switch
        checked={cardDisplayMode === "expanded"}
        onCheckedChange={(checked) => {
          setCardDisplayMode(checked ? "expanded" : "compact");
          if (!checked) {
            setExpandedSupplierIds([]);
          }
        }}
        aria-label={t("Always show full cards")}
      />
    </label>
  );

  const toggleSupplierCardDetails = (supplierId: string) => {
    setExpandedSupplierIds((current) =>
      current.includes(supplierId)
        ? current.filter((id) => id !== supplierId)
        : [...current, supplierId],
    );
  };

  const renderSupplierCard = (supplier: InventorySupplier) => {
    const typeMeta = getSupplierTypeMeta(supplier.supplierType);
    const contactItems = getSupplierContactItems(supplier).slice(0, 3);
    const isCardExpanded =
      cardDisplayMode === "expanded" ||
      expandedSupplierIds.includes(supplier.id);
    const supplierCountry = formatCountryDisplayName(
      supplier.country,
      getLanguage() === "el" ? "el" : "en",
    );
    const supplierSubtitle =
      supplier.legalName && supplier.legalName !== supplier.name
        ? supplier.legalName
        : [supplier.city, supplierCountry].filter(Boolean).join(", ") ||
          typeMeta.label;
    const itemCount = Number(supplier.itemCount ?? 0);
    const openOrderCount = Number(supplier.openOrderCount ?? 0);

    return (
      <Card
        key={supplier.id}
        data-card-display-mode={cardDisplayMode}
        data-card-expanded={isCardExpanded ? "true" : "false"}
        className="overflow-hidden border-border/80 transition-colors duration-200 ease-out hover:border-border-strong"
      >
        <CardHeader className="space-y-3 pb-4">
          <div className="flex items-start justify-between gap-3">
            <Button
              asChild
              type="button"
              variant="ghost"
              className="h-auto min-w-0 flex-1 justify-start rounded-md p-0 text-left font-normal hover:bg-transparent"
            >
              <Link to={`/operations/suppliers-orders/supplier/${supplier.id}`}>
                <div className="flex min-w-0 items-start gap-3">
                  <Avatar className="h-10 w-10 rounded-md border border-border bg-secondary text-muted-foreground">
                    <LocalAvatarImage
                      kind="supplier"
                      id={supplier.id}
                      src={supplier.avatarUrl}
                      alt={supplier.name}
                      className="object-cover"
                    />
                    <AvatarFallback className="rounded-md bg-secondary text-xs font-semibold">
                      {supplier.avatarUrl ? (
                        getSupplierInitials(supplier)
                      ) : (
                        <typeMeta.icon className="h-5 w-5" />
                      )}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="truncate text-lg leading-5">
                      {supplier.name}
                    </CardTitle>
                    <CardDescription className="truncate">
                      {supplierSubtitle}
                    </CardDescription>
                  </div>
                </div>
              </Link>
            </Button>
            <div className="flex items-center gap-1.5">
              <SupplierTypeBadge type={supplier.supplierType} />
              {cardDisplayMode === "compact" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-7 w-7 shrink-0 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  onClick={() => toggleSupplierCardDetails(supplier.id)}
                  aria-label={
                    isCardExpanded ? t("Hide more info") : t("Show more info")
                  }
                  title={
                    isCardExpanded ? t("Hide more info") : t("Show more info")
                  }
                >
                  {isCardExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>

        <div
          aria-hidden={!isCardExpanded}
          className={cn(
            "overflow-hidden transition-[max-height,opacity] duration-200 ease-out",
            isCardExpanded ? "max-h-[28rem] opacity-100" : "max-h-0 opacity-0",
          )}
        >
          <Link
            to={`/operations/suppliers-orders/supplier/${supplier.id}`}
            className="block w-full rounded-none text-inherit no-underline"
          >
            <CardContent className="space-y-4 pt-0">
              <div className="grid gap-2 text-sm text-muted-foreground">
                {contactItems.length > 0 ? (
                  contactItems.map((item) => (
                    <div
                      key={`${supplier.id}-${item.label}`}
                      className="flex items-center gap-2.5 truncate"
                    >
                      <item.icon className="h-3.5 w-3.5 shrink-0 text-primary/80" />
                      <span className="truncate">{item.value}</span>
                    </div>
                  ))
                ) : (
                  <div className="rounded-md border border-dashed border-border bg-secondary/25 px-3 py-3 text-sm text-muted-foreground">
                    {t("No contact details yet")}
                  </div>
                )}
              </div>

              <div className="grid gap-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border border-border bg-secondary/25 px-3 py-3">
                    <p className="korvin-eyebrow">
                      {t("Linked Items")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {itemCount}
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-secondary/25 px-3 py-3">
                    <p className="korvin-eyebrow">
                      {t("Open Orders")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {openOrderCount}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-secondary/25 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="korvin-eyebrow">
                      {t("Code")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-medium tabular-nums text-foreground">
                      {supplier.id}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <SupplierRating rating={supplier.rating} />
                  </div>
                </div>
              </div>
            </CardContent>
          </Link>
        </div>

        <CardFooter className="border-t border-border/60 p-1 pt-1">
          {canManage ? (
            <div className="grid w-full grid-cols-3 gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="w-full min-w-0 justify-center px-2"
                onClick={() => setHistorySupplier(supplier)}
              >
                <ClipboardList className="h-4 w-4" />
                {t("Orders")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="w-full min-w-0 justify-center px-2"
                onClick={() => onEdit(supplier)}
              >
                <Pencil className="h-4 w-4" />
                {t("Edit")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="w-full min-w-0 justify-center px-2 text-destructive hover:text-destructive"
                onClick={() => handleDelete(supplier)}
                aria-label={t("Delete supplier")}
                title={t("Delete supplier")}
              >
                <Trash2 className="h-4 w-4" />
                {t("Delete")}
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="w-full justify-center"
              onClick={() => setHistorySupplier(supplier)}
            >
              <ClipboardList className="h-4 w-4" />
              {t("Orders")}
            </Button>
          )}
        </CardFooter>
      </Card>
    );
  };

  const viewToggle = (
    <Button
      variant="outline"
      size="icon"
      className="shrink-0"
      onClick={() =>
        setViewMode((current) => (current === "cards" ? "table" : "cards"))
      }
      aria-label={
        viewMode === "cards" ? t("Show as table") : t("Show as cards")
      }
      title={viewMode === "cards" ? t("Show as table") : t("Show as cards")}
    >
      {viewMode === "cards" ? (
        <Rows3 className="h-4 w-4" />
      ) : (
        <LayoutGrid className="h-4 w-4" />
      )}
    </Button>
  );

  // Card-view display options (full cards + card ordering) behind a
  // dropdown-styled trigger matching the Columns button.
  const displayDropdown = (
    <DataTableDisplayPanel icon={ArrowUpDown}>
      <div className="space-y-3">
        {cardDisplayControls}
        {sortControls}
      </div>
    </DataTableDisplayPanel>
  );

  // ONE toolbar for both views: expandable search, faceted type/rating
  // filters, then Columns (table) or Display (cards), with the view
  // toggle at the far right.
  const toolbar = (
    <DataTableToolbar
      table={supplierTable}
     
      searchValue={supplierSearch.value}
      onSearchChange={handleSearchChange}
      searchPlaceholder={t("Search suppliers (name, code, email, tax ID)...")}
      showViewOptions={viewMode === "table"}
      trailing={viewToggle}
    >
      {viewMode === "cards" ? displayDropdown : null}
    </DataTableToolbar>
  );

  if (suppliers.length === 0) {
    return (
      <DataTableZeroState
        icon={
          <StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />
        }
        title={t("No suppliers yet")}
        description={t(
          "Add your first supplier to start tracking sourcing, pricing and performance.",
        )}
      />
    );
  }

  return (
    <>
      {viewMode === "table" ? (
        <DataTable
          table={supplierTable}
          summaryLabel={t("suppliers")}
          onRowClick={(supplier) =>
            navigate(`/operations/suppliers-orders/supplier/${supplier.id}`)
          }
        >
          {toolbar}
        </DataTable>
      ) : (
        <div className="space-y-4">
          {toolbar}
          {cardSuppliers.length === 0 ? (
            <EmptyState
              density="compact"
              icon={
                <StaticModuleIcon
                  module="suppliers-orders"
                  className="h-10 w-10 opacity-55"
                />
              }
              title={t("No suppliers match your filters")}
              description={t(
                "Try adjusting your search or filters to find what you need.",
              )}
              className="border border-dashed bg-transparent py-10"
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {supplierCardColumns.map((column, columnIndex) => (
                <div
                  key={`supplier-column-${columnIndex}`}
                  className="space-y-4"
                >
                  {column.map(renderSupplierCard)}
                </div>
              ))}
            </div>
          )}
          {cardSuppliers.length > pageSize ? (
            <DataTablePagination
              page={page}
              pageSize={pageSize}
              totalItems={cardSuppliers.length}
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize);
                setPage(1);
              }}
            />
          ) : null}
        </div>
      )}

      <DeleteConfirmDialog
        open={deleteDialog.open}
        entityType="inventory_supplier"
        entityId={deleteDialog.supplierId ?? undefined}
        title={t("Delete Supplier")}
        description={t(
          "This supplier will be permanently deleted. This action cannot be undone.",
        )}
        itemName={deleteDialog.supplierName || ""}
        onConfirm={confirmDelete}
        onCancel={() =>
          setDeleteDialog({ open: false, supplierId: null, supplierName: null })
        }
        isLoading={isDeleting}
      />

      <SupplierOrderHistoryDialog
        open={Boolean(historySupplier)}
        onOpenChange={(open) => {
          if (!open) {
            setHistorySupplier(null);
          }
        }}
        orders={historyOrders}
        supplier={historySupplier}
      />
    </>
  );
};

export default SuppliersTable;
