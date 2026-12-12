import { useMemo, useState } from "react";
import { MODULES } from "@/lib/modules";
import type { ColumnDef } from "@tanstack/react-table";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarBlankIcon, ClipboardTextIcon, CoinsIcon, PencilIcon, ShoppingCartIcon, FileMagnifyingGlassIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/ServicePageShell";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { RecordPhoto } from "@/components/profile-avatar/RecordPhoto";
import SupplierDialog from "./SupplierDialog";
import PurchaseOrdersTable from "@/features/purchase-orders/PurchaseOrdersTable";
import { purchaseVolume } from "@/features/purchase-orders/purchase-order-ui";
import { totalsByCurrency } from "@/shared/balances";
import {
  SupplierRating,
  SupplierTypeBadge,
  SUPPLIER_PAYMENT_METHOD,
  SUPPLIER_PAYMENT_TERMS,
  SUPPLIER_TYPE,
} from "./supplier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableContactLink,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection, NotesPageSection } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, ZeroState } from "@/components/ui/state";
import { useBusiness } from "@/context/BusinessContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { CHART_DAY, formatDate, formatMoney, formatTimeAgo, formatTotalsByCurrency, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { dayTotals } from "@/lib/metric-series";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { taxIdLabel } from "@/lib/tax-id-warning";
import { labelValue, t } from "@/lib/i18n";
import { updateInventorySupplierAvatar, type InventorySupplierContact } from "./suppliers-storage";
import type { ProductSupplierLink } from "@/features/products-services/catalog-storage";
import { api } from "@/lib/rpc-api";
import { avatarFallback, NotRecorded, AddressFacts } from "@/components/ui/record";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { Figure } from "@/components/ui/figure";
import { ACTIVE_PURCHASE_ORDER_STATUSES, isLiveExpense } from "@/shared/vocabularies";
import { CATALOG_ITEM_TYPE } from "@/features/products-services/catalog-ui";
import { RECORD_WORDING } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

const SupplierDetailPage = () => {
  const navigate = useNavigate();
  const { id: supplierId } = useParams();
  const [dialogOpen, setDialogOpen] = useState(false);

  const parsedSupplierId = supplierId?.trim() ?? "";
  const hasValidSupplierId = parsedSupplierId.length > 0;

  const supplierRead = useRpcQuery(api.suppliers.getSupplier, { id: parsedSupplierId }, { enabled: hasValidSupplierId });
  const supplierQueryData = supplierRead.data;

  const { data: ordersQueryData, isError: ordersFailed, refetch: reloadOrders } =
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

  const supplier = supplierQueryData ?? null;
  const orders = useMemo(() => ordersQueryData ?? [], [ordersQueryData]);
  const contacts = useMemo(() => supplier?.contacts ?? [], [supplier?.contacts]);
  const suppliedProducts = useMemo(() => productsQueryData ?? [], [productsQueryData]);

  // The supplier alone decides the page's state: its orders follow when they load.
  const hasResolvedSupplierDetail = supplierQueryData !== undefined;

  const primaryContact = useMemo<InventorySupplierContact | null>(() => {
    if (!contacts.length) return null;
    return contacts.find((contact) => contact.isPrimary) ?? contacts[0] ?? null;
  }, [contacts]);
  const openOrders = useMemo(
    () =>
      orders.filter((order) => ACTIVE_PURCHASE_ORDER_STATUSES.includes(order.status)),
    [orders],
  );
  const totalOrderValue = useMemo(() => purchaseVolume(orders, supplier?.currency ?? null), [orders, supplier?.currency]);
  const pendingValue = useMemo(
    () => totalsByCurrency(openOrders.map((order) => ({ currency: order.currency, amount: order.total ?? 0 })), supplier?.currency ?? null),
    [openOrders, supplier?.currency],
  );
  const lastOrderDate = useMemo(() => {
    const sorted = [...orders]
      .map((order) => order.orderDate)
      .filter((date): date is string => Boolean(date))
      .sort((a, b) => (a < b ? 1 : -1));
    return sorted[0] ?? null;
  }, [orders]);

  const { timeZone, currencyCode: businessCurrency } = useBusiness();
  const supplierCurrency = supplier?.currency;
  // One chart per currency the orders are in: amounts in different currencies are never added up.
  const volumeCharts = useDisplayMemo(() => {
    const live = orders.filter(isLiveExpense);
    const currencyOf = (order: (typeof live)[number]) => order.currency || supplierCurrency || businessCurrency || "";
    return [...new Set(live.map(currencyOf))].map((currency) => ({
      currency,
      data: dayTotals(
        live.filter((order) => currencyOf(order) === currency),
        (order) => order.orderDate,
        { timeZone, value: (order) => Number(order.total ?? 0) },
      ).map(({ day, total }) => ({ label: formatDate(day, CHART_DAY), value: total })),
    }));
  }, [orders, timeZone, supplierCurrency, businessCurrency]);

  // Two levels (DESIGN.md, "Detail page"): the module, then the record.
  const breadcrumb = (
    <Breadcrumbs
      items={[
        { label: t(MODULES["suppliers-orders"].label), to: MODULES["suppliers-orders"].path },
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
          {t(RECORD_WORDING.inventory_supplier.edit)}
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
      <Button onClick={() => navigate(MODULES["suppliers-orders"].path)}>
        <ArrowLeftIcon />
        {t("Back to suppliers")}
      </Button>
      }
    />
  );

  if (!hasValidSupplierId) {
    return (
      <ServicePageShell
        module="suppliers-orders"
        breadcrumbs={breadcrumb}
      >
        {notFound}
      </ServicePageShell>
    );
  }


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
              save={(image) => updateInventorySupplierAvatar(supplier.id, supplier.version, image)}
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
                { label: t("Rating"), value: <SupplierRating rating={supplier.rating} /> },
              ]}
            />
          ) : undefined
        }
        reads={[supplierRead]}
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
                value={formatTotalsByCurrency(pendingValue, supplierCurrency ?? null)}
                icon={CoinsIcon}
              />
              <MetricTile
                title={t("Purchase volume")}
                value={formatTotalsByCurrency(totalOrderValue, supplierCurrency ?? null)}
                icon={ShoppingCartIcon}
              />
              <MetricTile
                variant="status"
                title={t("Last order")}
                value={formatDate(lastOrderDate, RECORD_DATE)}
                hint={lastOrderDate ? formatTimeAgo(lastOrderDate) : undefined}
                icon={CalendarBlankIcon}
              />
            </div>
          ) : undefined
        }
      >
        {supplier ? (
          <div className="flex flex-col gap-[var(--section-gap)]">
            {volumeCharts.map(({ currency, data }) =>
              data.length > 0 ? (
                <section key={currency}>
                  <Card className="min-w-0">
                    <ValueLineBarChart
                      title={volumeCharts.length > 1 ? labelValue(t("Purchase volume"), currency) : t("Purchase volume")}
                      description={t("Total order value per date for this supplier")}
                      average
                      data={data}
                      formatValue={(v) => formatMoney(v, currency)}
                      className="h-full"
                    />
                  </Card>
                </section>
              ) : null,
            )}

            {/* Its orders on the page: no dialog between the supplier and them. */}
            <PageSection title={t("Purchase orders")}>
              <PurchaseOrdersTable
                related
                orders={orders}
                suppliers={[supplier]}
                loading={ordersQueryData === undefined && !ordersFailed}
                error={ordersFailed && ordersQueryData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadOrders()}
                emptyLabel={t("No purchase orders yet")}
              />
            </PageSection>

            <section className="kleaf-detail-grid">
              <Card>
                <CardHeader>
                  <CardTitle>{t("Business details")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FactList
                    items={[
                      { label: t("Legal Name"), value: supplier.legalName || supplier.name },
                      { label: taxIdLabel(supplier.country), value: supplier.taxId || <NotRecorded /> },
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
                      {
                        label: t("Email"),
                        value: supplier.email ? (
                          <span className="min-w-0 truncate">
                            <DataTableContactLink kind="email" value={supplier.email} />
                          </span>
                        ) : (
                          <NotRecorded />
                        ),
                      },
                      { label: t("Phone"), value: supplier.phone ? <DataTableContactLink kind="phone" value={supplier.phone} /> : <NotRecorded /> },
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
                  <AddressFacts address={supplier.address} city={supplier.city} postalCode={supplier.postalCode} region={supplier.region} country={supplier.country} />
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
                            {formatMoney(supplier.creditLimit, supplier.currency)}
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
                          {t(RECORD_WORDING.inventory_supplier.edit)}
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
                              <span className="min-w-0 truncate">
                                <DataTableContactLink kind="email" value={contact.email} />
                              </span>
                            ) : null}
                            {[contact.phone, contact.mobile].filter(Boolean).map((phone) => (
                              <DataTableContactLink key={phone} kind="phone" value={phone} />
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

            <NotesPageSection notes={supplier.notes} />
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
  currency?: string | null;
  loading: boolean;
}) {
  const columns = useDisplayMemo<ColumnDef<ProductSupplierLink>[]>(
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
            <DataTableAmountText>{formatMoney(row.original.costPrice, currency)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t(FIELD_LABELS.unitCost), align: "right" },
      },
    ],
    [currency],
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

  return (
    <DataTable table={table} loading={loading}>
      <DataTableToolbar table={table} exportName="supplier-products" />
    </DataTable>
  );
}

export default SupplierDetailPage;
