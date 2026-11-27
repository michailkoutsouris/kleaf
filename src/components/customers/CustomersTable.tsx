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
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Pencil,
  Rows3,
  ShoppingCart,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import PurchaseHistory from "@/components/customers/PurchaseHistory";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import {
  CustomerSegmentBadge,
  formatCustomerDate,
  getCustomerContactItems,
  getCustomerInitials,
  getCustomerTypeMeta,
} from "@/components/customers/customer-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { formatTimeAgo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { markLocalFirstTiming } from "@/lib/local-first-timing";
import { deleteCustomer, type Customer } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { CollapsibleRegion } from "@/components/ui/collapsible";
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
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import {
  Dialog,
} from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { Switch } from "@/components/ui/switch";
import type { DataTableOption } from "@/components/ui/data-table/types";

interface CustomersTableProps {
  customers: Customer[];
  onEdit: (customer: Customer) => void;
  onUpdate: () => void;
}

type SortField =
  | "full_name"
  | "last_purchase_date"
  | "total_purchases"
  | "customer_segment";
type SortOrder = "asc" | "desc";
type ViewMode = "cards" | "table";
type CardDisplayMode = "expanded" | "compact";

const CUSTOMER_CARD_DISPLAY_KEY = "korvin_customers_card_display";
const LG_BREAKPOINT = 1024;
const XXL_BREAKPOINT = 1536;

const getInitialCardDisplayMode = (): CardDisplayMode => {
  if (typeof window === "undefined") {
    return "compact";
  }

  const storedValue = window.localStorage.getItem(CUSTOMER_CARD_DISPLAY_KEY);

  return storedValue === "expanded" ? "expanded" : "compact";
};

const getCustomerDetailPath = (customerId: string) =>
  `/operations/customers/customer/${customerId}`;

const getCustomerCardColumnCount = () => {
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

const CustomersTable = ({
  customers,
  onEdit,
  onUpdate,
}: CustomersTableProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortField, setSortField] = useState<SortField>("full_name");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  // The list opens as a table: the compact, sortable view. Cards stay one click away.
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [cardDisplayMode, setCardDisplayMode] = useState<CardDisplayMode>(
    getInitialCardDisplayMode,
  );
  const [cardColumnCount, setCardColumnCount] = useState(
    getCustomerCardColumnCount,
  );
  const [expandedCustomerIds, setExpandedCustomerIds] = useState<string[]>([]);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    customerId: string | null;
    customerName: string | null;
  }>({ open: false, customerId: null, customerName: null });
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  useEffect(() => {
    markLocalFirstTiming("CustomersTable render customers", {
      count: customers.length,
      firstCustomerId: customers[0]?.id ?? null,
    });
  }, [customers]);

  const segmentFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "new", label: t("New") },
      { value: "regular", label: t("Regular") },
      { value: "vip", label: t("VIP") },
      { value: "inactive", label: t("Inactive") },
    ],
    [],
  );
  const typeFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "individual", label: t("Individual") },
      { value: "business", label: t("Business") },
    ],
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(CUSTOMER_CARD_DISPLAY_KEY, cardDisplayMode);
  }, [cardDisplayMode]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleResize = () => {
      setCardColumnCount(getCustomerCardColumnCount());
    };

    handleResize();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  const filteredCustomers = useMemo(() => {
    const normalizedSearchPhone = normalizePhoneSearchToken(searchQuery);
    const normalizedSearch = searchQuery.toLowerCase();

    return customers.filter((customer) => {
      const matchesSearch =
        searchQuery === "" ||
        customer.full_name.toLowerCase().includes(normalizedSearch) ||
        customer.company_name?.toLowerCase().includes(normalizedSearch) ||
        customer.email?.toLowerCase().includes(normalizedSearch) ||
        customer.phone?.includes(searchQuery) ||
        (normalizedSearchPhone !== "" &&
          normalizePhoneSearchToken(customer.phone).includes(
            normalizedSearchPhone,
          )) ||
        customer.tax_id?.includes(searchQuery);

      // Segment/type live exclusively on the table's faceted column
      // filters now — both views read the table's filtered rows.
      return matchesSearch;
    });
  }, [customers, searchQuery]);

  const sortedCustomers = useMemo(
    () =>
      [...filteredCustomers].sort((a, b) => {
        let aValue = a[sortField] as string | number | null | undefined;
        let bValue = b[sortField] as string | number | null | undefined;

        if (aValue === null || aValue === undefined) return 1;
        if (bValue === null || bValue === undefined) return -1;

        if (typeof aValue === "string") aValue = aValue.toLowerCase();
        if (typeof bValue === "string") bValue = bValue.toLowerCase();

        if (aValue < bValue) return sortOrder === "asc" ? -1 : 1;
        if (aValue > bValue) return sortOrder === "asc" ? 1 : -1;
        return 0;
      }),
    [filteredCustomers, sortField, sortOrder],
  );

  const handleDelete = (customer: Customer) => {
    setDeleteDialog({
      open: true,
      customerId: customer.id,
      customerName: customer.full_name,
    });
  };

  // The row being deleted steps back at once (DataTable's pending rows) and
  // stays so until the list is read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const customerId = deleteDialog.customerId;
    if (!customerId) return;

    setPendingRowIds(new Set([customerId]));
    try {
      await deleteCustomer(customerId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Customer deleted successfully"),
      });
      onUpdate();
    } catch {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete customer"),
        variant: "destructive",
      });
    } finally {
      setDeleteDialog({ open: false, customerId: null, customerName: null });
    }
  };

  const sortOptions: Array<{ field: SortField; label: string }> = [
    { field: "full_name", label: t("Customer") },
    { field: "last_purchase_date", label: t("Last Purchase") },
    { field: "total_purchases", label: t("Total Purchases") },
    { field: "customer_segment", label: t("Segment") },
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

  const tableColumns = useMemo<ColumnDef<Customer>[]>(() => {
    const defs: ColumnDef<Customer>[] = [
      {
        id: "customer",
        accessorFn: (customer) => customer.full_name,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => {
          const customer = row.original;
          // A business is listed under its contact; its company name follows when it differs.
          const company =
            customer.company_name && customer.company_name !== customer.full_name ? customer.company_name : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="h-6 w-6 rounded-sm border border-border bg-secondary text-secondary-foreground">
                <LocalAvatarImage
                  kind="customer"
                  id={customer.id}
                  src={customer.avatar_url}
                  alt={customer.full_name}
                  className="object-cover"
                />
                {/* A person shows their initials, a business the building glyph: the type at a glance. */}
                <AvatarFallback className="rounded-sm bg-secondary text-[0.625rem] font-semibold">
                  {customer.customer_type === "business" ? (
                    <Building2 className="h-3.5 w-3.5" />
                  ) : (
                    getCustomerInitials(customer)
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 items-baseline gap-2">
                <DataTablePrimaryText data-row-primary>{customer.full_name}</DataTablePrimaryText>
                {company ? <DataTableSecondaryText>{company}</DataTableSecondaryText> : null}
              </span>
            </div>
          );
        },
        enableHiding: false,
        meta: { label: t("Customer") },
      },
      {
        id: "type",
        accessorFn: (customer) => customer.customer_type,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => {
          const typeMeta = getCustomerTypeMeta(row.original.customer_type);
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
              <typeMeta.icon className="h-3.5 w-3.5" />
              {typeMeta.label}
            </div>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: typeFilterOptions,
        },
      },
      {
        id: "email",
        accessorFn: (customer) => customer.email ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Email")} />
        ),
        cell: ({ row }) =>
          row.original.email ? (
            <span className="block max-w-[16rem] truncate">{row.original.email}</span>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Email") },
      },
      {
        id: "phone",
        accessorFn: (customer) => customer.phone ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Phone")} />
        ),
        cell: ({ row }) =>
          row.original.phone ? (
            <span className="whitespace-nowrap">
              {formatPhoneDisplayValue(row.original.phone) || row.original.phone}
            </span>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Phone") },
      },
      {
        id: "lastPurchase",
        accessorFn: (customer) => customer.last_purchase_date ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Last Purchase")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>
            {formatCustomerDate(row.original.last_purchase_date)}
          </DataTableDateText>
        ),
        meta: { label: t("Last Purchase") },
      },
      {
        id: "totalPurchases",
        accessorFn: (customer) => customer.total_purchases || 0,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total Purchases")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatAmount(row.original.total_purchases)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Total Purchases") },
      },
      {
        id: "segment",
        accessorFn: (customer) => customer.customer_segment,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Segment")} />
        ),
        cell: ({ row }) => (
          <CustomerSegmentBadge segment={row.original.customer_segment} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Segment"),
          variant: "multiSelect",
          options: segmentFilterOptions,
        },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const customer = row.original;
        return (
          <div
            className="flex items-center justify-end gap-0.5"
            onClick={(event) => event.stopPropagation()}
          >
            <DataTableIconActionButton
              onClick={() => setHistoryCustomer(customer)}
              title={t("Purchase History")}
              aria-label={t("Purchase History")}
            >
              <ShoppingCart className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              onClick={() => onEdit(customer)}
              title={t("Edit customer")}
              aria-label={t("Edit customer")}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              onClick={() => handleDelete(customer)}
              title={t("Delete customer")}
              aria-label={t("Delete customer")}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        );
      },
      enableSorting: false,
      enableHiding: false,
      size: 112,
    });
    return defs;
  }, [onEdit, segmentFilterOptions, typeFilterOptions, currencyCode]);

  const customerTable = useReactTable({
    data: sortedCustomers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
      // The avatar already tells a person from a business; the column is one click away in Columns.
      columnVisibility: { type: false },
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
  // then keeps its own card ordering.
  const cardCustomers = customerTable
    .getFilteredRowModel()
    .rows.map((row) => row.original);

  const customerCardColumns = (() => {
    const columns = Array.from(
      { length: cardColumnCount },
      () => [] as Customer[],
    );

    cardCustomers.forEach((customer, index) => {
      columns[index % cardColumnCount].push(customer);
    });

    return columns.filter((column) => column.length > 0);
  })();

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
            setExpandedCustomerIds([]);
          }
        }}
        aria-label={t("Always show full cards")}
      />
    </label>
  );

  const toggleCustomerCardDetails = (customerId: string) => {
    setExpandedCustomerIds((current) =>
      current.includes(customerId)
        ? current.filter((id) => id !== customerId)
        : [...current, customerId],
    );
  };

  const renderCustomerCard = (customer: Customer) => {
    const typeMeta = getCustomerTypeMeta(customer.customer_type);
    const contactItems = getCustomerContactItems(customer).slice(0, 3);
    const isCardExpanded =
      cardDisplayMode === "expanded" ||
      expandedCustomerIds.includes(customer.id);
    const customerSubtitle =
      customer.customer_type === "business"
        ? customer.company_name || typeMeta.label
        : t("Individual").toLocaleLowerCase();
    let relativePurchase: string | null = null;

    if (customer.last_purchase_date) {
      try {
        relativePurchase = formatTimeAgo(customer.last_purchase_date);
      } catch {
        relativePurchase = null;
      }
    }

    return (
      <Card
        key={customer.id}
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
              <Link to={getCustomerDetailPath(customer.id)}>
                <div className="flex min-w-0 items-start gap-3">
                  <Avatar className="h-10 w-10 rounded-md border border-border bg-secondary text-muted-foreground">
                    <LocalAvatarImage
                      kind="customer"
                      id={customer.id}
                      src={customer.avatar_url}
                      alt={customer.full_name}
                      className="object-cover"
                    />
                    <AvatarFallback className="rounded-md bg-secondary text-xs font-semibold">
                      {customer.avatar_url ? (
                        getCustomerInitials(customer)
                      ) : (
                        <typeMeta.icon className="h-5 w-5" />
                      )}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="truncate text-lg leading-5">
                      {customer.full_name}
                    </CardTitle>
                    <CardDescription className="truncate">
                      {customerSubtitle}
                    </CardDescription>
                  </div>
                </div>
              </Link>
            </Button>
            <div className="flex items-center gap-1.5">
              <CustomerSegmentBadge segment={customer.customer_segment} />
              {cardDisplayMode === "compact" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-7 w-7 shrink-0 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  onClick={() => toggleCustomerCardDetails(customer.id)}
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

        <CollapsibleRegion open={isCardExpanded}>
          <Link
            to={getCustomerDetailPath(customer.id)}
            className="block w-full rounded-none text-inherit no-underline"
          >
            <CardContent className="space-y-4 pt-0">
              <div className="grid gap-2 text-sm text-muted-foreground">
                {contactItems.length > 0 ? (
                  contactItems.map((item) => (
                    <div
                      key={`${customer.id}-${item.label}`}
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
                      {t("Total Spent")}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {formatAmount(customer.total_purchases)}
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-secondary/25 px-3 py-3">
                    <p className="korvin-eyebrow">
                      {t("Avg. Purchase")}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {formatAmount(customer.average_purchase_value)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-secondary/25 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="korvin-eyebrow">
                      {t("Last Purchase")}
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {formatCustomerDate(customer.last_purchase_date)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CalendarDays className="h-4 w-4 text-primary/80" />
                    <span>
                      {relativePurchase || t("Waiting for first sale")}
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Link>
        </CollapsibleRegion>

        <CardFooter className="border-t border-border/60 p-1 pt-1">
          <div className="grid w-full grid-cols-3 gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="w-full min-w-0 justify-center px-2"
              onClick={() => setHistoryCustomer(customer)}
            >
              <ShoppingCart className="h-4 w-4" />
              {t("History")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="w-full min-w-0 justify-center px-2"
              onClick={() => onEdit(customer)}
            >
              <Pencil className="h-4 w-4" />
              {t("Edit")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="w-full min-w-0 justify-center px-2 text-destructive hover:text-destructive"
              onClick={() => handleDelete(customer)}
              aria-label={t("Delete customer")}
              title={t("Delete customer")}
            >
              <Trash2 className="h-4 w-4" />
              {t("Delete")}
            </Button>
          </div>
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

  // ONE toolbar for both views: expandable search, faceted type/segment
  // filters, then Columns (table) or Display (cards), with the view
  // toggle at the far right.
  const toolbar = (
    <DataTableToolbar
      table={customerTable}
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("Search customers (name, email, phone, tax ID)...")}
      showViewOptions={viewMode === "table"}
      trailing={viewToggle}
    >
      {viewMode === "cards" ? displayDropdown : null}
    </DataTableToolbar>
  );

  if (customers.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="customers" className="h-10 w-10" />}
        title={t("No customers yet")}
        description={t(
          "Add your first customer to start building purchase history and reporting.",
        )}
      />
    );
  }

  return (
    <>
      {viewMode === "table" ? (
        <DataTable
          table={customerTable}
          summaryLabel={t("customers")}
          pendingRowIds={pendingRowIds}
          onRowClick={(customer) => navigate(getCustomerDetailPath(customer.id))}
        >
          {toolbar}
        </DataTable>
      ) : (
        <div className="space-y-4">
          {toolbar}
          {cardCustomers.length === 0 ? (
            <EmptyState
              density="compact"
              icon={
                <StaticModuleIcon
                  module="customers"
                  className="h-10 w-10 opacity-55"
                />
              }
              title={t("No customers match your filters")}
              description={t(
                "Try adjusting your search or filters to find what you need.",
              )}
              className="border border-dashed bg-transparent py-10"
            />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {customerCardColumns.map((column, columnIndex) => (
                  <div
                    key={`customer-column-${columnIndex}`}
                    className="space-y-4"
                  >
                    {column.map(renderCustomerCard)}
                  </div>
                ))}
              </div>
              {/* The card view has no pager, so it carries the record count
                  the table view gets from its pagination row. */}
              <p className="text-xs text-muted-foreground">
                {t("Showing")} {cardCustomers.length} {t("of")}{" "}
                {customers.length} {t("customers")}
              </p>
            </>
          )}
        </div>
      )}

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Customer")}
        description={t(
          "This customer and their history will be permanently deleted. This action cannot be undone.",
        )}
        onCancel={() =>
          setDeleteDialog({ open: false, customerId: null, customerName: null })
        }
        onConfirm={confirmDelete}
        itemName={deleteDialog.customerName || ""}
        entityType="customer"
        entityId={deleteDialog.customerId ?? undefined}
      />

      <Dialog
        open={historyCustomer !== null}
        onOpenChange={(open) => {
          if (!open) setHistoryCustomer(null);
        }}
      >
        <FormDialogShell
          contentClassName="max-w-3xl"
          title={t("Purchase History")}
          description={historyCustomer?.full_name}
        >
          {historyCustomer ? (
            <PurchaseHistory customerId={historyCustomer.id} />
          ) : null}
          <FormDialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setHistoryCustomer(null)}
            >
              <X className="h-4 w-4" />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
};

export default CustomersTable;
