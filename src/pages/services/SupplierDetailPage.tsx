import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  ClipboardList,
  Coins,
  Pencil,
  ShoppingCart,
} from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import { SupplierOrdersTable } from "@/components/suppliers/SupplierOrderHistoryDialog";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { DotGrid, Sparkline } from "@/components/ui/metric-charts";
import { MetricTile, shareOfTotal } from "@/components/ui/metric-tile";
import { monthlySeries } from "@/lib/metric-series";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useToast } from "@/hooks/use-toast";
import { formatDate, formatLocale, formatTimeAgo, useBusinessTimeZone } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import {
  updateInventorySupplierAvatar,
  type InventorySupplier,
  type InventorySupplierContact,
  type ProductSupplierLink,
  type PurchaseOrder,
  type PurchaseOrderStatus,
} from "@/lib/storage";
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
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false);
  const [avatarOverrideUrl, setAvatarOverrideUrl] = useState<
    string | null | undefined
  >(undefined);

  const parsedSupplierId = supplierId?.trim() ?? "";
  const hasValidSupplierId = parsedSupplierId.length > 0;

  const { data: supplierQueryData, isPending: supplierInitialLoading } =
    useRpcQuery(
      api.inventory.getInventorySupplier,
      { id: parsedSupplierId },
      { enabled: hasValidSupplierId },
    );

  const { data: ordersQueryData } =
    useRpcQuery(
      api.purchaseOrders.listPurchaseOrders,
      { supplierId: parsedSupplierId },
      { enabled: hasValidSupplierId },
    );
  // Only a supplier that is there has products to ask for (a deleted one's answer 404).
  const { data: productsQueryData } = useRpcQuery(
    api.productSuppliers.listSupplierProducts,
    { supplierId: parsedSupplierId },
    { enabled: hasValidSupplierId && Boolean(supplierQueryData) },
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

  // The supplier alone decides loading and not-found: its orders follow when they load.
  const isLoading = hasValidSupplierId && supplierInitialLoading;
  const hasResolvedSupplierDetail = supplierQueryData !== undefined;
  const locale = formatLocale(); // memo key: formats changed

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
      await updateInventorySupplierAvatar(supplier.id, null);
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
  const businessTimeZone = useBusinessTimeZone(); // memo key: a month is this zone's
  // Purchase volume by month, counted as the figure is: cancelled orders left out.
  const volumeByMonth = useMemo(
    () =>
      monthlySeries(
        orders.filter((order) => order.status !== "cancelled"),
        (order) => order.orderDate,
        (order) => Number(order.total ?? 0),
      ),
    [orders, businessTimeZone],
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
        label: formatDate(date, { day: "numeric", month: "short", year: "2-digit" }),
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

  // Two levels (DESIGN.md, "Detail page"): the module, then the record.
  const breadcrumb = (
    <Breadcrumbs
      items={[
        { label: t("Suppliers & Orders"), to: "/operations/suppliers-orders" },
        ...(supplier ? [{ label: supplier.name }] : []),
      ]}
    />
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
        <Button onClick={handleEdit}>
          <Pencil className="h-4 w-4" />
          {t("Edit supplier")}
        </Button>
      </>
    ) : null,
  );

  if (!hasValidSupplierId) {
    return (
      <ServicePageShell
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

  const notRecorded = <span className="font-normal text-muted-foreground">{t("Not recorded")}</span>;
  const phoneText = (phone: string | null | undefined) => (phone ? formatPhoneDisplayValue(phone) || phone : null);

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumb}
        media={
          supplier ? (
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
              onUpdate={() => setAvatarDialogOpen(true)}
              onRemove={handleRemoveAvatar}
              ariaLabel={t("Change profile photo")}
            />
          ) : undefined
        }
        title={
          supplier ? (
            <span className="inline-flex flex-wrap items-center gap-2.5">
              <span>{supplier.name}</span>
              <SupplierTypeBadge type={supplier.supplierType} />
            </span>
          ) : (
            t("Suppliers")
          )
        }
        description={
          supplier ? (
            <DetailFacts
              items={[
                { label: t("Code"), value: <span className="font-mono tabular-nums">{supplier.id}</span> },
                { label: t("Rating"), value: <SupplierRating rating={supplier.rating} emptyLabel={t("Unrated")} /> },
                ...(supplier.notes ? [{ label: t("Notes"), value: supplier.notes }] : []),
              ]}
            />
          ) : undefined
        }
        showInitialSkeleton={isLoading}
        metrics={
          supplier ? (
            <div className="korvin-metric-grid">
              <MetricTile
                title={t("Open Orders")}
                value={<span className="font-mono tabular-nums">{openOrders.length}</span>}
                hint={shareOfTotal(openOrders.length, orders.length)}
                chart={<DotGrid filled={openOrders.length} total={orders.length} />}
                icon={ClipboardList}
              />
              <MetricTile
                title={t("Pending Value")}
                value={
                  <span className="font-mono tabular-nums">{formatSupplierCurrency(pendingValue, supplierCurrency)}</span>
                }
                icon={Coins}
              />
              <MetricTile
                title={t("Purchase volume")}
                value={
                  <span className="font-mono tabular-nums">
                    {formatSupplierCurrency(totalOrderValue, supplierCurrency)}
                  </span>
                }
                hint={t("By month")}
                chart={<Sparkline values={volumeByMonth} />}
                icon={ShoppingCart}
              />
              <MetricTile
                title={t("Last order")}
                value={<span className="font-mono tabular-nums">{formatSupplierDate(lastOrderDate)}</span>}
                hint={lastOrderDate ? formatTimeAgo(lastOrderDate) : undefined}
                icon={CalendarDays}
              />
            </div>
          ) : undefined
        }
        showFatalError={!isLoading && hasResolvedSupplierDetail && !supplier}
        fatalErrorTitle={t("No supplier found")}
        fatalErrorDescription={t("This supplier record could not be located.")}
        fatalErrorAction={
          <Button onClick={() => navigate("/operations/suppliers-orders")}>
            <ArrowLeft className="h-4 w-4" />
            {t("Back to suppliers")}
          </Button>
        }
      >
        {supplier ? (
          <div className="flex flex-col gap-[var(--section-gap)]">
            {/* ── Purchases over time ──────────────────────────── */}
            {chartData.length > 0 ? (
              <section>
                <Card className="min-w-0">
                  <ValueLineBarChart
                    title={t("Purchase volume")}
                    description={t("Total order value per date for this supplier")}
                    averageLabel={formatSupplierCurrency(chartAverage, supplierCurrency)}
                    data={chartData}
                    formatValue={(v) => formatSupplierCurrency(v, supplierCurrency)}
                    className="h-full"
                  />
                </Card>
              </section>
            ) : null}

            {/* ── Its orders, on the page: no dialog between the supplier and them ── */}
            <PageSection title={t("Purchase Orders")}>
              {ordersQueryData === undefined || orders.length > 0 ? (
                <SupplierOrdersTable
                  orders={orders}
                  supplierCurrency={supplierCurrency}
                  loading={ordersQueryData === undefined}
                />
              ) : (
                <Card>
                  <CardContent className="p-0">
                    <SupplierOrdersTable orders={orders} supplierCurrency={supplierCurrency} />
                  </CardContent>
                </Card>
              )}
            </PageSection>

            {/* ── The record's facts ───────────────────────────── */}
            <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Legal Name"), value: supplier.legalName || supplier.name },
                      { label: t("Tax ID"), value: supplier.taxId || notRecorded },
                      { label: t("Tax Office"), value: supplier.taxOffice || notRecorded },
                    ]}
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t("Contact details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Email"), value: supplier.email ? <span className="min-w-0 truncate">{supplier.email}</span> : notRecorded },
                      { label: t("Phone"), value: phoneText(supplier.phone) ?? notRecorded },
                      {
                        label: t("Website"),
                        value: supplier.website ? (
                          <span className="min-w-0 truncate">{supplier.website.replace(/^https?:\/\//, "")}</span>
                        ) : (
                          notRecorded
                        ),
                      },
                    ]}
                  />
                </CardContent>
              </Card>

              <Card className="flex flex-col">
                <CardHeader>
                  <CardTitle>{t("Address details")}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col">
                  <SupplierCountryFigure
                    fullAddress={getSupplierAddress(supplier)}
                    country={supplier.country}
                    className="flex-1"
                  />
                </CardContent>
              </Card>
            </section>

            <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Financial")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Payment Terms"), value: getSupplierPaymentTermsLabel(supplier.paymentTerms) },
                      { label: t("Payment Method"), value: getSupplierPaymentMethodLabel(supplier.paymentMethod) },
                      { label: t("Currency"), value: supplier.currency || notRecorded },
                      {
                        label: t("Credit Limit"),
                        value: supplier.creditLimit ? (
                          <span className="font-mono tabular-nums">
                            {formatSupplierCurrency(supplier.creditLimit, supplier.currency)}
                          </span>
                        ) : (
                          notRecorded
                        ),
                      },
                      { label: t("Bank Name"), value: supplier.bankName || notRecorded },
                      ...(supplier.bankIban
                        ? [{ label: t("IBAN"), value: <span className="font-mono tabular-nums">{supplier.bankIban}</span> }]
                        : []),
                    ]}
                  />
                </CardContent>
              </Card>

              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle>{t("People")}</CardTitle>
                </CardHeader>
                <CardContent>
                  {contacts.length === 0 ? (
                    <EmptyState
                      density="compact"
                      title={t("No contacts added yet")}
                      description={t("Add contact people for this supplier")}
                      action={
                        <Button variant="outline" onClick={handleEdit}>
                          <Pencil />
                          {t("Edit supplier")}
                        </Button>
                      }
                    />
                  ) : (
                    <FactList
                      items={contacts.map((contact) => ({
                        label: (
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <span className="font-medium text-foreground">{contact.name || t("Contact")}</span>
                            {contact.role ? <span>{contact.role}</span> : null}
                            {contact === primaryContact ? (
                              <Badge variant="secondary" icon={null}>
                                {t("Primary")}
                              </Badge>
                            ) : null}
                          </span>
                        ),
                        value: (
                          <span className="flex min-w-0 flex-wrap justify-end gap-x-4 gap-y-0.5 font-normal">
                            {contact.email ? (
                              <a href={`mailto:${contact.email}`} className="truncate text-primary hover:underline">
                                {contact.email}
                              </a>
                            ) : null}
                            {[contact.phone, contact.mobile].filter(Boolean).map((phone) => (
                              <span key={phone} className="whitespace-nowrap">
                                {phoneText(phone)}
                              </span>
                            ))}
                          </span>
                        ),
                      }))}
                    />
                  )}
                </CardContent>
              </Card>
            </section>

            <PageSection title={t("Supplied products")}>
              <Card>
                <CardContent className={suppliedProducts.length === 0 ? "p-0" : "px-1 py-1"}>
                  {suppliedProducts.length === 0 ? (
                    <EmptyState
                      density="compact"
                      icon={<StaticModuleIcon module="products-services" />}
                      title={t("No linked products yet")}
                      description={t("Products linked to this supplier appear here.")}
                    />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("Product")}</TableHead>
                          <TableHead>{t("Type")}</TableHead>
                          <TableHead>{t("Supplier SKU")}</TableHead>
                          <TableHead className="text-right">{t("Unit cost")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {suppliedProducts.map((product) => (
                          <TableRow key={product.id}>
                            <TableCell>
                              <DataTablePrimaryText>{product.productName}</DataTablePrimaryText>
                            </TableCell>
                            <TableCell className="text-muted-foreground">{t(product.itemType)}</TableCell>
                            <TableCell>
                              {product.supplierSku ? (
                                <DataTableCodeText>{product.supplierSku}</DataTableCodeText>
                              ) : (
                                <DataTablePlaceholder>-</DataTablePlaceholder>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {product.costPrice ? (
                                <DataTableAmountText>
                                  {formatSupplierCurrency(product.costPrice, supplier.currency)}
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
            </PageSection>
          </div>
        ) : null}
      </ServicePageShell>

      {supplier ? (
        <SupplierDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          supplier={supplier}
          onUpdate={() => {}}
        />
      ) : null}

      {supplier ? (
        <ProfileAvatarEditorDialog
          open={avatarDialogOpen}
          onOpenChange={setAvatarDialogOpen}
          title={t("Profile photo")}
          localImage={{ kind: "supplier", id: supplier.id }}
          onSave={async (image, localImageUrl) => {
            await updateInventorySupplierAvatar(supplier.id, image);
            setAvatarOverrideUrl(localImageUrl);
          }}
        />
      ) : null}
    </>
  );
};

export default SupplierDetailPage;
