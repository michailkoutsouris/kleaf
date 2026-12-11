import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarBlankIcon, ClipboardTextIcon, CoinsIcon, PencilIcon, ShoppingCartIcon, FileMagnifyingGlassIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { RecordPhoto } from "@/components/profile-avatar/RecordPhoto";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import { SupplierOrdersTable } from "@/components/suppliers/SupplierOrderHistoryDialog";
import {
  SupplierRating,
  SupplierTypeBadge,
  formatSupplierCurrency,
  formatSupplierDate,
  SUPPLIER_PAYMENT_METHOD,
  SUPPLIER_PAYMENT_TERMS,
  SUPPLIER_TYPE,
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
import { Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, ZeroState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { formatDate, formatLocale, formatTimeAgo } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t, useLanguage } from "@/lib/i18n";
import {
  updateInventorySupplierAvatar,
  type InventorySupplier,
  type InventorySupplierContact,
  type ProductSupplierLink,
  type PurchaseOrder,
} from "@/lib/storage";
import { formatPhoneDisplayValue } from "@/shared/phone";
import { api } from "@/lib/rpc-api";
import { avatarFallback, NotRecorded, AddressFacts, RECORD_LINK_CLASS } from "@/components/ui/record";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";
import { ACTIVE_PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";
import { CATALOG_ITEM_TYPE } from "@/components/catalog/catalog-ui";


const SupplierDetailPage = () => {
  const navigate = useNavigate();
  const { supplierId } = useParams();
  const [dialogOpen, setDialogOpen] = useState(false);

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
    () => (supplierQueryData as InventorySupplier | null) ?? null,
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
      ? `kleaf - ${supplier.name}`
      : `kleaf - ${t("Suppliers")}`;
  }, [supplier]);


  const primaryContact = useMemo<InventorySupplierContact | null>(() => {
    if (!contacts.length) return null;
    return contacts.find((contact) => contact.isPrimary) ?? contacts[0] ?? null;
  }, [contacts]);
  const openOrders = useMemo(
    () =>
      orders.filter((order) => ACTIVE_PURCHASE_ORDER_STATUSES.includes(order.status)),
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
          <PencilIcon />
          {t("Edit supplier")}
        </Button>
      </>
    ) : null,
  );

  const notFound = (

    <ZeroState
      icon={<FileMagnifyingGlassIcon />}
      title={t("No supplier found")}
      description={t("This supplier record could not be located.")}
      action={
      <Button onClick={() => navigate("/operations/suppliers-orders")}>
        <ArrowLeftIcon />
        {t("Back to suppliers")}
      </Button>
      }
    />
  );

  if (!hasValidSupplierId) {
    return (
      <ServicePageShell
        title={t("Suppliers & Orders")}
        breadcrumbs={breadcrumb}
      >
        {notFound}
      </ServicePageShell>
    );
  }

  const phoneText = (phone: string | null | undefined) => (phone ? formatPhoneDisplayValue(phone) || phone : null);

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumb}
        media={
          supplier ? (
            <RecordPhoto
              id={supplier.id}
              name={supplier.name}
              imageUrl={supplier.avatarUrl}
              fallback={avatarFallback(supplier.name, SUPPLIER_TYPE.icon(supplier.supplierType))}
              save={(image) => updateInventorySupplierAvatar(supplier.id, image)}
            />
          ) : undefined
        }
        title={supplier ? supplier.name : t("Suppliers")}
        badge={supplier ? <SupplierTypeBadge type={supplier.supplierType} /> : undefined}
        description={
          supplier ? (
            <DetailFacts
              items={[
                { label: t("Code"), value: <Figure>{supplier.id}</Figure> },
                { label: t("Rating"), value: <SupplierRating rating={supplier.rating} emptyLabel={t("Unrated")} /> },
                ...(supplier.notes ? [{ label: t("Notes"), value: supplier.notes }] : []),
              ]}
            />
          ) : undefined
        }
        state={isLoading ? "loading" : "ready"}
        metrics={
          supplier ? (
            <div className="kleaf-metric-grid">
              <MetricTile
                variant="progress"
                title={t("Open orders")}
                value={openOrders.length}
                unit={ofTotal(String(orders.length))}
                chart={<Meter part={openOrders.length} total={orders.length} />}
                icon={ClipboardTextIcon}
              />
              <MetricTile
                title={t("Pending Value")}
                value={formatSupplierCurrency(pendingValue, supplierCurrency)}
                icon={CoinsIcon}
              />
              <MetricTile
                title={t("Purchase volume")}
                value={formatSupplierCurrency(totalOrderValue, supplierCurrency)}
                icon={ShoppingCartIcon}
              />
              <MetricTile
                variant="status"
                title={t("Last order")}
                value={formatSupplierDate(lastOrderDate)}
                hint={lastOrderDate ? formatTimeAgo(lastOrderDate) : undefined}
                icon={CalendarBlankIcon}
              />
            </div>
          ) : undefined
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
                    average
                    data={chartData}
                    formatValue={(v) => formatSupplierCurrency(v, supplierCurrency)}
                    className="h-full"
                  />
                </Card>
              </section>
            ) : null}

            {/* ── Its orders, on the page: no dialog between the supplier and them ── */}
            <PageSection title={t("Purchase orders")}>
              <SupplierOrdersTable
                orders={orders}
                supplierCurrency={supplierCurrency}
                loading={ordersQueryData === undefined}
              />
            </PageSection>

            {/* ── The record's facts ───────────────────────────── */}
            <section className="kleaf-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Legal Name"), value: supplier.legalName || supplier.name },
                      { label: t("Tax ID"), value: supplier.taxId || <NotRecorded /> },
                      { label: t("Tax Office"), value: supplier.taxOffice || <NotRecorded /> },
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
                      { label: t("Email"), value: supplier.email ? <span className="min-w-0 truncate">{supplier.email}</span> : <NotRecorded /> },
                      { label: t("Phone"), value: phoneText(supplier.phone) ?? <NotRecorded /> },
                      {
                        label: t("Website"),
                        value: supplier.website ? (
                          <span className="min-w-0 truncate">{supplier.website.replace(/^https?:\/\//, "")}</span>
                        ) : (
                          <NotRecorded />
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
                <CardContent>
                  <AddressFacts address={supplier.address} city={supplier.city} postalCode={supplier.postalCode} country={supplier.country} />
                </CardContent>
              </Card>
            </section>

            <section className="kleaf-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Financial")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Payment Terms"), value: SUPPLIER_PAYMENT_TERMS.label(supplier.paymentTerms) || <NotRecorded /> },
                      { label: t("Payment method"), value: SUPPLIER_PAYMENT_METHOD.label(supplier.paymentMethod) || <NotRecorded /> },
                      { label: t("Currency"), value: supplier.currency || <NotRecorded /> },
                      {
                        label: t("Credit limit"),
                        value: supplier.creditLimit ? (
                          <Figure>
                            {formatSupplierCurrency(supplier.creditLimit, supplier.currency)}
                          </Figure>
                        ) : (
                          <NotRecorded />
                        ),
                      },
                      { label: t("Bank Name"), value: supplier.bankName || <NotRecorded /> },
                      ...(supplier.bankIban
                        ? [{ label: t("IBAN"), value: <Figure>{supplier.bankIban}</Figure> }]
                        : []),
                    ]}
                  />
                </CardContent>
              </Card>

              <Card className="col-span-2">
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
                          <PencilIcon />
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
                              <Badge tone="neutral" icon={null}>
                                {t("Primary")}
                              </Badge>
                            ) : null}
                          </span>
                        ),
                        value: (
                          <span className="flex min-w-0 flex-wrap justify-end gap-x-4 gap-y-0.5 font-normal">
                            {contact.email ? (
                              <a href={`mailto:${contact.email}`} className={cn(RECORD_LINK_CLASS, "truncate")}>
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
              <SuppliedProductsTable
                products={suppliedProducts}
                currency={supplier.currency}
                loading={productsQueryData === undefined}
              />
            </PageSection>
          </div>
        ) : hasResolvedSupplierDetail ? (
          notFound
        ) : null}
      </ServicePageShell>

      {supplier ? (
        <SupplierDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          supplier={supplier}
        />
      ) : null}
    </>
  );
};

/** The products this supplier is linked to, with its SKU and unit cost for each. */
function SuppliedProductsTable({
  products,
  currency,
  loading,
}: {
  products: ProductSupplierLink[];
  currency?: string;
  loading: boolean;
}) {
  const language = useLanguage();
  const columns = useMemo<ColumnDef<ProductSupplierLink>[]>(
    () => [
      {
        id: "product",
        accessorKey: "productName",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.productName}</DataTablePrimaryText>,
        meta: { label: t("Product") },
      },
      {
        id: "type",
        accessorFn: (product) => CATALOG_ITEM_TYPE.label(product.itemType),
        cell: ({ row }) => <span className="text-muted-foreground">{CATALOG_ITEM_TYPE.label(row.original.itemType)}</span>,
        meta: { label: t("Type") },
      },
      {
        id: "sku",
        accessorFn: (product) => product.supplierSku ?? "",
        cell: ({ row }) =>
          row.original.supplierSku ? <DataTableCodeText>{row.original.supplierSku}</DataTableCodeText> : <DataTablePlaceholder />,
        meta: { label: t("Supplier SKU") },
      },
      {
        id: "cost",
        accessorFn: (product) => product.costPrice ?? 0,
        cell: ({ row }) =>
          row.original.costPrice ? (
            <DataTableAmountText>{formatSupplierCurrency(row.original.costPrice, currency)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Unit cost"), align: "right" },
      },
    ],
    [currency, language],
  );
  const table = useDataTable({ data: products, columns, getRowId: (row) => row.id });

  if (products.length === 0 && !loading) {
    return (
      <ZeroState
        icon={<StaticModuleIcon module="products-services" />}
        title={t("No linked products yet")}
        description={t("Products linked to this supplier appear here.")}
      />
    );
  }

  return <DataTable table={table} loading={loading} />;
}

export default SupplierDetailPage;
