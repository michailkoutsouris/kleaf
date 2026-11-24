import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import {
  ArrowLeft,
  Banknote,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Globe,
  Landmark,
  Mail,
  NotebookPen,
  PackageCheck,
  PackageOpen,
  Pencil,
  Phone,
  ShoppingCart,
  Star,
  UserCircle2,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { ChartCardSurface } from "@/components/dashboard/ChartCardSurface";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import { SupplierOrderHistoryDialog } from "@/components/suppliers/SupplierOrderHistoryDialog";
import {
  SupplierCountryFigure,
  SupplierRating,
  SupplierTypeBadge,
  formatSupplierCurrency,
  formatSupplierDate,
  getSupplierAddress,
  getSupplierPaymentMethodLabel,
  getSupplierPaymentTermsLabel,
  getSupplierTypeMeta,
} from "@/components/suppliers/supplier-ui";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { MetricTile } from "@/components/ui/metric-tile";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useToast } from "@/hooks/use-toast";
import { useOrgRole } from "@/hooks/useOrgRole";
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { getLanguage, t } from "@/lib/i18n";
import type {
  InventorySupplier,
  InventorySupplierContact,
  ProductSupplierLink,
  PurchaseOrder,
  PurchaseOrderStatus,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import { formatPhoneDisplayValue } from "@/shared/phone";
import { api } from "@/lib/rpc-api";

type SupplierQueryRecord = InventorySupplier;

const ACTIVE_ORDER_STATUSES: PurchaseOrderStatus[] = [
  "pending",
  "approved",
  "ordered",
  "partial",
];

const SupplierDetailPage = () => {
  const navigate = useNavigate();
  const { supplierId } = useParams();
  const { hasOrganization } = useAuth();
  const { toast } = useToast();
  const { canEdit } = useOrgRole();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false);
  const [avatarOverrideUrl, setAvatarOverrideUrl] = useState<
    string | null | undefined
  >(undefined);
  const [historyOpen, setHistoryOpen] = useState(false);

  const parsedSupplierId = supplierId?.trim() ?? "";
  const hasValidSupplierId = parsedSupplierId.length > 0;

  const { data: supplierQueryData, isPending: supplierInitialLoading } =
    useRpcQuery(
      api.inventory.getInventorySupplier,
      { id: parsedSupplierId },
      { enabled: hasOrganization && hasValidSupplierId },
    );

  const { data: ordersQueryData, isPending: ordersInitialLoading } =
    useRpcQuery(
      api.purchaseOrders.listPurchaseOrders,
      { supplierId: parsedSupplierId },
      { enabled: hasOrganization && hasValidSupplierId },
    );
  const { data: productsQueryData } = useRpcQuery(
    api.productSuppliers.listSupplierProducts,
    { supplierId: parsedSupplierId },
    { enabled: hasOrganization && hasValidSupplierId },
  );

  const supplier = useMemo(
    () => (supplierQueryData as SupplierQueryRecord | null) ?? null,
    [supplierQueryData],
  );
  const orders = useMemo(
    () => (ordersQueryData ?? []) as PurchaseOrder[],
    [ordersQueryData],
  );
  const contacts = useMemo<InventorySupplierContact[]>(
    () => supplier?.contacts ?? [],
    [supplier?.contacts],
  );
  const suppliedProducts = useMemo(
    () => (productsQueryData ?? []) as ProductSupplierLink[],
    [productsQueryData],
  );

  const isLoading =
    hasOrganization &&
    hasValidSupplierId &&
    (supplierInitialLoading || ordersInitialLoading);
  const hasResolvedSupplierDetail =
    supplierQueryData !== undefined && ordersQueryData !== undefined;
  const locale = getLanguage() === "el" ? el : enUS;

  useEffect(() => {
    document.title = supplier
      ? `LM Korvin - ${supplier.name}`
      : `LM Korvin - ${t("Suppliers")}`;
  }, [supplier]);

  const supplierInitials = useMemo(() => {
    if (!supplier) return "";
    return supplier.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();
  }, [supplier]);
  const supplierTypeMeta = useMemo(
    () => (supplier ? getSupplierTypeMeta(supplier.supplierType) : null),
    [supplier],
  );

  const primaryContact = useMemo<InventorySupplierContact | null>(() => {
    if (!contacts.length) return null;
    return contacts.find((contact) => contact.isPrimary) ?? contacts[0] ?? null;
  }, [contacts]);
  const displayedAvatarUrl =
    avatarOverrideUrl !== undefined ? avatarOverrideUrl : supplier?.avatarUrl;

  useEffect(() => {
    setAvatarOverrideUrl(undefined);
  }, [supplier?.id, supplier?.avatarUrl]);

  const handleRemoveAvatar = async () => {
    if (!supplier) {
      return;
    }

    try {
      await rpcMutation(api.inventory.updateInventorySupplierAvatar, {
        id: supplier.id,
        storageId: null,
        clientMutationId: createClientMutationId(),
      });
      setAvatarOverrideUrl(null);
      toast({
        title: t("Avatar removed"),
        description: t("The profile photo has been removed."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error
            ? t(error.message)
            : t("The profile photo could not be removed."),
        variant: "destructive",
      });
    }
  };

  const openOrders = useMemo(
    () =>
      orders.filter((order) => ACTIVE_ORDER_STATUSES.includes(order.status)),
    [orders],
  );
  const receivedOrders = useMemo(
    () => orders.filter((order) => order.status === "received"),
    [orders],
  );
  const totalOrderValue = useMemo(
    () =>
      orders.reduce((sum, order) => {
        if (order.status === "cancelled") return sum;
        return sum + Number(order.total ?? 0);
      }, 0),
    [orders],
  );
  const pendingValue = useMemo(
    () => openOrders.reduce((sum, order) => sum + Number(order.total ?? 0), 0),
    [openOrders],
  );
  const lastOrderDate = useMemo(() => {
    const sorted = [...orders]
      .map((order) => order.orderDate)
      .filter((date): date is string => Boolean(date))
      .sort((a, b) => (a < b ? 1 : -1));
    return sorted[0] ?? null;
  }, [orders]);

  const chartData = useMemo(() => {
    const byDate = new Map<string, { label: string; value: number }>();

    orders.forEach((order) => {
      if (!order.orderDate || order.status === "cancelled") return;

      const date = new Date(order.orderDate);
      if (Number.isNaN(date.getTime())) return;

      const key = order.orderDate.slice(0, 10);
      const existing = byDate.get(key) ?? {
        label: format(date, "d MMM yy", { locale }),
        value: 0,
      };

      existing.value += Number(order.total ?? 0);
      byDate.set(key, existing);
    });

    return [...byDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, value]) => value);
  }, [locale, orders]);

  const chartAverage = useMemo(() => {
    if (chartData.length === 0) return 0;
    const total = chartData.reduce((sum, d) => sum + d.value, 0);
    return total / chartData.length;
  }, [chartData]);

  const supplierCurrency = supplier?.currency;

  const breadcrumb = (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Link
        to="/operations"
        className="transition-colors hover:text-foreground"
      >
        {t("Operations")}
      </Link>
      <ChevronRight className="h-4 w-4" />
      <Link
        to="/operations/suppliers-orders"
        className="transition-colors hover:text-foreground"
      >
        {t("Suppliers & Orders")}
      </Link>
      {supplier ? (
        <>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground">{supplier.name}</span>
        </>
      ) : null}
    </div>
  );

  const handleEdit = () => {
    if (!supplier) return;
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
  };

  useSetPageActions(
    supplier ? (
      <>
        {canEdit ? (
          <Button onClick={handleEdit}>
            <Pencil className="h-4 w-4" />
            {t("Edit supplier")}
          </Button>
        ) : null}
      </>
    ) : null,
  );

  if (!hasValidSupplierId) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.suppliersOrders}
        title={t("Suppliers & Orders")}
        breadcrumbs={breadcrumb}
        showFatalError
        fatalErrorTitle={t("No supplier found")}
        fatalErrorDescription={t("This supplier record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/suppliers-orders")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to suppliers")}
          </Button>
        }
      />
    );
  }

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.suppliersOrders}
        breadcrumbs={breadcrumb}
        title={
          supplier ? (
            <span className="inline-flex items-center gap-4">
              <span className="shrink-0">
                <ProfileAvatarButton
                  imageUrl={displayedAvatarUrl}
                  name={supplier.name}
                  fallback={
                    displayedAvatarUrl ? (
                      supplierInitials
                    ) : supplierTypeMeta ? (
                      <supplierTypeMeta.icon className="h-6 w-6" />
                    ) : (
                      supplierInitials
                    )
                  }
                  localImage={{ kind: "supplier", id: supplier.id }}
                  onUpdate={
                    canEdit ? () => setAvatarDialogOpen(true) : undefined
                  }
                  onRemove={canEdit ? handleRemoveAvatar : undefined}
                  ariaLabel={t("Change profile photo")}
                />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="inline-flex items-center gap-2.5">
                  <span>{supplier.name}</span>
                  <SupplierTypeBadge
                    type={supplier.supplierType}
                    className="h-8 px-3.5 text-sm font-medium"
                  />
                </span>
                <span className="inline-flex flex-wrap items-center gap-2 text-sm font-normal text-muted-foreground">
                  <span className="font-mono tabular-nums text-[0.78rem] uppercase tracking-[0.04em]">
                    {supplier.id}
                  </span>
                  {supplier.notes ? (
                    <>
                      <span className="text-border">·</span>
                      <span className="max-w-[28rem] truncate">
                        {supplier.notes}
                      </span>
                    </>
                  ) : null}
                  <span className="text-border">·</span>
                  <SupplierRating
                    rating={supplier.rating}
                    emptyLabel={t("Unrated")}
                    starClassName="text-[1.05rem]"
                  />
                </span>
              </span>
            </span>
          ) : (
            t("Suppliers")
          )
        }
        description={undefined}
        showInitialSkeleton={isLoading}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
            contentHeightClassName="h-[540px]"
          />
        }
        showFatalError={
          !isLoading &&
          hasResolvedSupplierDetail &&
          hasOrganization &&
          !supplier
        }
        fatalErrorTitle={t("No supplier found")}
        fatalErrorDescription={t("This supplier record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/suppliers-orders")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to suppliers")}
          </Button>
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to start building supplier records and procurement history.",
            )}
          />
        }
      >
        {supplier ? (
          <div className="flex flex-col gap-[var(--section-gap)]">
            {/* ── Metrics + chart ──────────────────────────────── */}
            <section className="grid gap-4 xl:grid-cols-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <MetricTile
                  title={t("Open Orders")}
                  value={
                    <span className="font-mono tabular-nums">
                      {openOrders.length}
                    </span>
                  }
                  icon={ClipboardList}
                />
                <MetricTile
                  title={t("Pending Value")}
                  value={
                    <span className="font-mono tabular-nums">
                      {formatSupplierCurrency(pendingValue, supplierCurrency)}
                    </span>
                  }
                  icon={ShoppingCart}
                />
                <MetricTile
                  title={t("Received")}
                  value={
                    <span className="font-mono tabular-nums">
                      {receivedOrders.length}
                    </span>
                  }
                  icon={PackageCheck}
                />
                <MetricTile
                  title={t("Products")}
                  value={
                    <span className="font-mono tabular-nums">
                      {suppliedProducts.length}
                    </span>
                  }
                  icon={PackageOpen}
                />
              </div>

              <ChartCardSurface className="min-w-0 xl:col-span-3">
                {chartData.length > 0 ? (
                  <ValueLineBarChart
                    title={t("Purchase volume")}
                    description={t(
                      "Total order value per date for this supplier",
                    )}
                    headerAction={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setHistoryOpen(true)}
                      >
                        <ShoppingCart className="h-4 w-4" />
                        {t("Purchase Orders")}
                      </Button>
                    }
                    averageLabel={formatSupplierCurrency(
                      chartAverage,
                      supplierCurrency,
                    )}
                    data={chartData}
                    formatValue={(v) =>
                      formatSupplierCurrency(v, supplierCurrency)
                    }
                    className="h-full"
                  />
                ) : (
                  <>
                    <CardHeader>
                      <CardTitle>{t("Purchase volume")}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <EmptyState
                        density="compact"
                        icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
                        title={t("No purchase orders yet")}
                        description={t(
                          "Orders you send to this supplier will start building the chart automatically.",
                        )}
                        className="border-0 bg-secondary/25 py-12"
                      />
                    </CardContent>
                  </>
                )}
              </ChartCardSurface>
            </section>

            {/* ── 3-column info row ───────────────────────────── */}
            <section className="grid gap-4 lg:grid-cols-3">
              {/* A. Business details */}
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <DetailRow
                    label={t("Legal Name")}
                    value={supplier.legalName || supplier.name}
                    icon={Building2}
                  />
                  <DetailRow
                    label={t("Tax ID")}
                    value={supplier.taxId || t("Not recorded")}
                    icon={NotebookPen}
                  />
                  <DetailRow
                    label={t("Tax Office")}
                    value={supplier.taxOffice || t("Not recorded")}
                    icon={Landmark}
                  />
                </CardContent>
              </Card>

              {/* B. Contact details */}
              <Card>
                <CardHeader>
                  <CardTitle>{t("Contact details")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <DetailRow
                    label={t("Email")}
                    value={supplier.email || t("Not recorded")}
                    icon={Mail}
                  />
                  <DetailRow
                    label={t("Phone")}
                    value={
                      supplier.phone
                        ? formatPhoneDisplayValue(supplier.phone) ||
                          supplier.phone
                        : t("Not recorded")
                    }
                    icon={Phone}
                  />
                  <DetailRow
                    label={t("Website")}
                    value={
                      supplier.website
                        ? supplier.website.replace(/^https?:\/\//, "")
                        : t("Not recorded")
                    }
                    icon={Globe}
                  />
                </CardContent>
              </Card>

              {/* C. Address details with map */}
              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>{t("Address details")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <SupplierCountryFigure
                    address={supplier.address}
                    fullAddress={getSupplierAddress(supplier)}
                    city={supplier.city}
                    postalCode={supplier.postalCode}
                    country={supplier.country}
                    className="min-h-[160px] flex-1"
                  />
                </CardContent>
              </Card>
            </section>

            {/* ── Financial strip ──────────────────────────────── */}
            <section>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
                  <CardTitle>{t("Financial")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <InlineKeyValue
                      label={t("Payment Terms")}
                      value={getSupplierPaymentTermsLabel(
                        supplier.paymentTerms,
                      )}
                    />
                    <InlineKeyValue
                      label={t("Payment Method")}
                      value={getSupplierPaymentMethodLabel(
                        supplier.paymentMethod,
                      )}
                    />
                    <InlineKeyValue
                      label={t("Currency")}
                      value={supplier.currency || t("Not recorded")}
                    />
                    <InlineKeyValue
                      label={t("Bank Name")}
                      value={supplier.bankName || t("Not recorded")}
                    />
                    <InlineKeyValue
                      label={t("Credit Limit")}
                      value={
                        supplier.creditLimit
                          ? formatSupplierCurrency(
                              supplier.creditLimit,
                              supplier.currency,
                            )
                          : t("Not recorded")
                      }
                    />
                  </div>
                  {supplier.bankIban ? (
                    <div className="flex items-center gap-2 rounded-md border border-dashed border-border bg-secondary/20 px-3 py-2">
                      <Banknote className="h-4 w-4 text-muted-foreground" />
                      <span className="korvin-eyebrow">
                        {t("IBAN")}
                      </span>
                      <span className="ml-auto font-mono text-sm tabular-nums text-foreground">
                        {supplier.bankIban}
                      </span>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </section>

            {/* ── People ──────────────────────────────────────── */}
            <section>
              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>{t("People")}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                  {contacts.length === 0 ? (
                    <div className="lg:col-span-2 xl:col-span-3">
                      <EmptyState
                        density="compact"
                        icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
                        title={t("No contacts added yet")}
                        description={t("Add contact people for this supplier")}
                        className="border-0 bg-transparent py-8"
                      />
                    </div>
                  ) : (
                    contacts.map((contact, index) => (
                      <ContactRow
                        key={contact.id || `${contact.name}-${index}`}
                        contact={contact}
                        isPrimary={
                          primaryContact
                            ? contact === primaryContact ||
                              (Boolean(contact.id) &&
                                contact.id === primaryContact.id)
                            : index === 0
                        }
                      />
                    ))
                  )}
                </CardContent>
              </Card>
            </section>

            <section>
              <Card>
                <CardHeader>
                  <CardTitle>{t("Supplied products")}</CardTitle>
                </CardHeader>
                <CardContent>
                  {suppliedProducts.length === 0 ? (
                    <EmptyState
                      density="compact"
                      icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
                      title={t("No linked products yet")}
                      description={t(
                        "Products linked to this supplier appear here.",
                      )}
                      className="border-0 bg-transparent py-8"
                    />
                  ) : (
                    <Table>
                      <TableBody>
                        {suppliedProducts.map((product) => (
                          <TableRow key={product.id}>
                            <TableCell>
                              <DataTableTextStack>
                                <DataTablePrimaryText>
                                  {product.productName}
                                </DataTablePrimaryText>
                                <DataTableSecondaryText>
                                  {t(product.itemType)}
                                </DataTableSecondaryText>
                              </DataTableTextStack>
                            </TableCell>
                            <TableCell>
                              <DataTableCodeText>
                                {product.supplierSku || t("No supplier SKU")}
                              </DataTableCodeText>
                            </TableCell>
                            <TableCell className="text-right">
                              {product.costPrice ? (
                                <DataTableAmountText>
                                  {formatSupplierCurrency(
                                    product.costPrice,
                                    supplier.currency,
                                  )}
                                </DataTableAmountText>
                              ) : (
                                <DataTablePlaceholder>-</DataTablePlaceholder>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </section>
          </div>
        ) : (
          <LoadingState
            className="rounded-[1.5rem] py-12"
            label={t("Loading supplier workspace...")}
          />
        )}
      </ServicePageShell>

      {supplier && canEdit ? (
        <SupplierDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          supplier={supplier}
          onUpdate={() => {}}
        />
      ) : null}

      {supplier && canEdit ? (
        <ProfileAvatarEditorDialog
          open={avatarDialogOpen}
          onOpenChange={setAvatarDialogOpen}
          title={t("Profile photo")}
          localImage={{ kind: "supplier", id: supplier.id }}
          onSave={async (storageId, localImageUrl) => {
            await rpcMutation(api.inventory.updateInventorySupplierAvatar, {
              id: supplier.id,
              storageId,
              clientMutationId: createClientMutationId(),
            });
            setAvatarOverrideUrl(localImageUrl);
          }}
        />
      ) : null}

      <SupplierOrderHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        orders={orders}
        supplier={supplier}
      />
    </>
  );
};

function DetailRow({
  label,
  value,
  icon: Icon,
  labelBadge,
  tone = "default",
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  labelBadge?: ReactNode;
  tone?: "default" | "subtle";
}) {
  const isSubtle = tone === "subtle";

  return (
    <div
      className={cn(
        "relative isolate flex items-start gap-3 overflow-hidden rounded-md px-3 py-3",
        isSubtle
          ? "border border-dashed border-border bg-secondary/20"
          : "border border-border bg-secondary/25",
      )}
    >
      {!isSubtle ? (
        <div
          aria-hidden
          className="pointer-events-none absolute -right-2 -bottom-1 z-0 text-foreground/[0.04]"
          style={{ perspective: "400px" }}
        >
          <Icon
            className="h-24 w-24"
            strokeWidth={0.8}
            style={{
              transform: "rotateX(12deg) rotateY(-20deg) rotateZ(8deg)",
              maskImage: "linear-gradient(135deg, transparent 5%, black 55%)",
              WebkitMaskImage:
                "linear-gradient(135deg, transparent 5%, black 55%)",
            }}
          />
        </div>
      ) : null}
      <div
        className={cn(
          "relative z-10 rounded-md p-1.5 text-muted-foreground",
          isSubtle
            ? "border border-border/70 bg-card/60"
            : "border border-border bg-card",
        )}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="korvin-eyebrow">
            {label}
          </p>
          {labelBadge ? <div className="shrink-0">{labelBadge}</div> : null}
        </div>
        <p
          className={cn(
            "mt-1 text-sm font-medium text-foreground",
            value === t("Not recorded") && "text-muted-foreground",
          )}
        >
          {value}
        </p>
      </div>
    </div>
  );
}

function InlineKeyValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="korvin-eyebrow">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-medium text-foreground">
        {value}
      </p>
    </div>
  );
}

function ContactRow({
  contact,
  isPrimary = false,
}: {
  contact: InventorySupplierContact;
  isPrimary?: boolean;
}) {
  const phone = contact.phone
    ? formatPhoneDisplayValue(contact.phone) || contact.phone
    : null;
  const mobile = contact.mobile
    ? formatPhoneDisplayValue(contact.mobile) || contact.mobile
    : null;

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-md px-3 py-3",
        isPrimary
          ? "border border-border/70 bg-secondary/20"
          : "border border-dashed border-border bg-secondary/10",
      )}
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
        <UserCircle2 className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <DataTablePrimaryText>
            {contact.name || t("Contact")}
          </DataTablePrimaryText>
          {isPrimary ? (
            <Badge
              icon={Star}
              variant="default"
              className="px-1.5 py-0 text-[0.6rem]"
            >
              {t("Primary")}
            </Badge>
          ) : null}
        </div>
        {contact.role ? (
          <DataTableSecondaryText>{contact.role}</DataTableSecondaryText>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {contact.email ? (
            <a
              href={`mailto:${contact.email}`}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
            >
              <Mail className="h-3 w-3" />
              <span className="truncate">{contact.email}</span>
            </a>
          ) : null}
          {phone ? (
            <a
              href={`tel:${contact.phone}`}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
            >
              <Phone className="h-3 w-3" />
              <span className="truncate">{phone}</span>
            </a>
          ) : null}
          {mobile ? (
            <a
              href={`tel:${contact.mobile}`}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
            >
              <Phone className="h-3 w-3" />
              <span className="truncate">{mobile}</span>
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default SupplierDetailPage;
