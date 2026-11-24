import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, AlertCircle, Users, TrendingUp, Euro, Calculator, Receipt, Upload } from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import CustomerSalesReport from "@/components/reports/CustomerSalesReport";
import { ReceivablesSection } from "@/components/reports/ReceivablesSection";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import CustomerSaleDialog from "@/components/reports/CustomerSaleDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { useToast } from "@/hooks/use-toast";
import { downloadCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import {
  deleteCustomerSale,
  type Customer,
  type CustomerSaleRecord,
} from "@/lib/storage";
import { createCustomerSaleInvoice } from "@/lib/invoices-storage";
import { DeliveryNoteDialog } from "@/components/invoicing/DeliveryNoteDialog";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ReportsPageMetrics = {
  customersWithSales: number;
  totalRevenue: number;
  totalTransactions: number;
  averageTransaction: number;
};

type VatSummaryRateRow = {
  rate: number;
  net: number;
  vat: number;
  gross: number;
};

// Mirrors the payment-method labels rendered by CustomerSalesReport.
const getSalePaymentMethodLabel = (
  paymentMethod: string | undefined,
): string => {
  const normalized =
    paymentMethod === "bank_transfer" ? "transfer" : paymentMethod;
  switch (normalized) {
    case "cash":
      return t("Cash");
    case "card":
      return t("Card");
    case "transfer":
      return t("Bank Transfer");
    case "other":
      return t("Other");
    default:
      return paymentMethod ?? "";
  }
};

const formatVatAmount = (amount: number) =>
  `€${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const SalesService = () => {
  const { toast } = useToast();
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [saleDialog, setSaleDialog] = useState<{
    open: boolean;
    sale?: CustomerSaleRecord;
  }>({ open: false });
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
    customerName: string | null;
  }>({ open: false, sale: null, customerName: null });
  const [deliveryDialog, setDeliveryDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
  }>({ open: false, sale: null });
  const [invoiceDialog, setInvoiceDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
  }>({ open: false, sale: null });
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Sales");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const { data: pageData, isPending: isLoading } = useRpcQuery<{
    customers?: Customer[];
    sales?: CustomerSaleRecord[];
    metrics?: ReportsPageMetrics;
  }>(
    api.pageData.getReportsPageData,
    {},
    { enabled: hasOrganization },
  );

  const customers = pageData?.customers ?? [];
  const sales = useMemo(() => pageData?.sales ?? [], [pageData?.sales]);
  const hasResolvedReportsPage = pageData !== undefined;

  // ── VAT summary (client-side, current year's quarters) ─────────────
  const vatYear = new Date().getFullYear();
  const [vatQuarter, setVatQuarter] = useState<number>(
    () => Math.floor(new Date().getMonth() / 3) + 1,
  );

  const vatSummary = useMemo(() => {
    const startMonth = (vatQuarter - 1) * 3;
    const byRate = new Map<number, VatSummaryRateRow>();
    const totals = { net: 0, vat: 0, gross: 0 };
    for (const sale of sales) {
      if (!sale.date) continue;
      const saleDate = new Date(sale.date);
      if (Number.isNaN(saleDate.getTime())) continue;
      if (saleDate.getFullYear() !== vatYear) continue;
      const month = saleDate.getMonth();
      if (month < startMonth || month > startMonth + 2) continue;
      for (const item of sale.items ?? []) {
        // lineTotal is gross (VAT-inclusive): derive net + VAT from the rate.
        const gross = Number(item.lineTotal) || 0;
        const rate = Number(item.vatRate) || 0;
        const net = gross / (1 + rate / 100);
        const vat = gross - net;
        const row = byRate.get(rate) ?? { rate, net: 0, vat: 0, gross: 0 };
        row.net += net;
        row.vat += vat;
        row.gross += gross;
        byRate.set(rate, row);
        totals.net += net;
        totals.vat += vat;
        totals.gross += gross;
      }
    }
    return {
      rows: [...byRate.values()].sort((a, b) => b.rate - a.rate),
      ...totals,
    };
  }, [sales, vatQuarter, vatYear]);

  // Daily gross sales for the selected quarter (chart series).
  const vatDailySeries = useMemo(() => {
    const startMonth = (vatQuarter - 1) * 3;
    const byDay = new Map<string, number>();
    for (const sale of sales) {
      const d = new Date(sale.date);
      if (Number.isNaN(d.getTime())) continue;
      if (d.getFullYear() !== vatYear) continue;
      const q = Math.floor(d.getMonth() / 3);
      if (q !== vatQuarter - 1) continue;
      const key = sale.date.slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + Number(sale.amount ?? 0));
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, total]) => ({
        date,
        label: date.slice(8, 10) + "/" + date.slice(5, 7),
        total: Math.round(total * 100) / 100,
      }));
  }, [sales, vatQuarter, vatYear]);

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `lm-korvin-sales-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        t("Date"),
        t("Customer"),
        t("Amount"),
        t("Payment Method"),
        t("Items"),
        t("Notes"),
      ],
      sales.map((sale) => [
        sale.date,
        sale.customerName,
        Number(sale.amount).toFixed(2),
        getSalePaymentMethodLabel(sale.paymentMethod),
        sale.items?.length ?? 0,
        sale.notes ?? "",
      ]),
    );
  }, [sales]);

  const handleAddSale = useCallback(() => {
    if (!canEdit) return;
    setSaleDialog({ open: true });
  }, [canEdit]);

  const handleEditSale = useCallback(
    (sale: CustomerSaleRecord) => {
      if (!canEdit) return;
      setSaleDialog({ open: true, sale });
    },
    [canEdit]
  );

  const handleCloseSaleDialog = useCallback(() => {
    setSaleDialog({ open: false });
  }, []);

  const handleDeleteSale = useCallback(
    (sale: CustomerSaleRecord, customerName: string) => {
      if (!canEdit) return;
      setDeleteDialog({
        open: true,
        sale,
        customerName,
      });
    },
    [canEdit]
  );

  const handleSendForInvoicing = useCallback(
    (sale: CustomerSaleRecord) => {
      if (!canEdit) return;
      setInvoiceDialog({ open: true, sale });
    },
    [canEdit],
  );

  const handleIssueDeliveryNote = useCallback(
    (sale: CustomerSaleRecord) => {
      if (!canEdit) return;
      setDeliveryDialog({ open: true, sale });
    },
    [canEdit],
  );

  const formatSaleDisplayId = useCallback((sale: CustomerSaleRecord) => {
    return sale.id;
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteDialog.sale) return;

    setIsDeleting(true);
    try {
      await deleteCustomerSale(deleteDialog.sale.id);
      toast({
        title: t("Sale deleted"),
        description: t("The customer sale has been removed successfully."),
      });
      setDeleteDialog({ open: false, sale: null, customerName: null });
    } catch (error) {
      console.error("Error deleting sale:", error);
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete sale. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  }, [deleteDialog.sale, toast]);

  useSetPageActions(
    hasOrganization && canEdit ? (
      <>
        <Button onClick={handleAddSale}>
          <AnimatedAddIcon />
          {t("Record Sale")}
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="!h-10 !w-10 shrink-0 grow-0 rounded-md"
          aria-label={t("Export CSV")}
          title={t("Export CSV")}
          onClick={handleExportCsv}
          disabled={sales.length === 0}
        >
          <Upload className="h-4 w-4" />
        </Button>
      </>
    ) : null
  );

  const metrics = useMemo<ReportsPageMetrics>(() => {
    if (pageData?.metrics) {
      return pageData.metrics;
    }

    const totalRevenue = sales.reduce(
      (sum, sale) => sum + Number(sale.amount),
      0,
    );
    const totalTransactions = sales.length;

    return {
      customersWithSales: new Set(
        sales
          .filter(
            (sale) =>
              sale.customerId !== null && sale.customerId !== undefined,
          )
          .map((sale) => String(sale.customerId)),
      ).size,
      totalRevenue,
      totalTransactions,
      averageTransaction:
        totalTransactions > 0 ? totalRevenue / totalTransactions : 0,
    };
  }, [pageData?.metrics, sales]);

  const vatQuarterSwitcher = (
    <div className="shrink-0">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={String(vatQuarter)}
        onValueChange={(v) => {
          if (v) setVatQuarter(Number(v));
        }}
        className="hidden gap-0 rounded-md sm:flex"
      >
        {[1, 2, 3, 4].map((quarter) => (
          <ToggleGroupItem
            key={quarter}
            value={String(quarter)}
            className="h-[var(--control-h)] rounded-none first:rounded-l-md last:rounded-r-md border-l-0 first:border-l shadow-none"
          >
            {t(`Quarter ${quarter}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Select
        value={String(vatQuarter)}
        onValueChange={(v) => setVatQuarter(Number(v))}
      >
        <SelectTrigger className="flex w-28 sm:hidden">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[1, 2, 3, 4].map((quarter) => (
            <SelectItem key={quarter} value={String(quarter)}>
              {`Q${quarter} ${vatYear}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const showInitialSkeleton = isLoading;

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.sales}
        kicker={t("Revenue and customer transactions")}
        title={t("Sales")}
        description={t("Monitor revenue, transaction volume, and customer purchase history in one place.")}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState description={t("Create your organization first to unlock sales activity tracking and customer transaction history.")} />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Customers with Sales")}
              value={
                <span className="font-mono tabular-nums">
                  {isLoading ? "-" : metrics.customersWithSales.toLocaleString()}
                </span>
              }
              icon={Users}
            />
            <MetricTile
              title={t("Total Revenue")}
              value={
                <span className="font-mono tabular-nums">
                  {isLoading
                    ? "-"
                    : `€${metrics.totalRevenue.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`}
                </span>
              }
              icon={Euro}
            />
            <MetricTile
              title={t("Total Transactions")}
              value={
                <span className="font-mono tabular-nums">
                  {isLoading ? "-" : metrics.totalTransactions.toLocaleString()}
                </span>
              }
              icon={TrendingUp}
            />
            <MetricTile
              title={t("Average Transaction")}
              value={
                <span className="font-mono tabular-nums">
                  {isLoading
                    ? "-"
                    : `€${metrics.averageTransaction.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`}
                </span>
              }
              icon={Calculator}
            />
          </div>
        }
      >
        <div className="!mt-[calc(1rem-var(--section-gap))] space-y-4 section-change">
          <Card className="relative overflow-hidden border-0 bg-[linear-gradient(135deg,hsl(var(--secondary)_/_0.9)_0%,hsl(var(--card)_/_0.98)_52%,rgb(var(--korvin-page-accent-rgb)_/_0.18)_100%)] dark:bg-[linear-gradient(135deg,hsl(0_0%_17%_/_0.94)_0%,hsl(0_0%_8%_/_0.98)_52%,rgb(var(--korvin-page-accent-rgb)_/_0.22)_100%)]">
            <CardHeader className="relative z-10 flex flex-row items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-stretch justify-between gap-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-3xl font-semibold tabular-nums">
                      {formatVatAmount(vatSummary.vat)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t("VAT collected")}
                    </span>
                  </div>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[rgb(var(--korvin-page-accent-rgb)_/_0.2)] bg-[rgb(var(--korvin-page-accent-rgb)_/_0.1)] text-[rgb(var(--korvin-page-accent-rgb))]">
                    <Receipt className="h-5 w-5" />
                  </div>
                </div>
                <CardDescription>
                  {t(
                    "Covers recorded customer sales for the selected quarter. VAT is derived from gross (VAT-inclusive) line totals.",
                  )}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="relative z-10 space-y-3">
              {vatSummary.rows.length > 0 ? (
                <>
                  {/* Static totals the hero doesn't show (net + gross);
                      the chart's own floating label covers hovered days. */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
                      <span className="flex items-baseline gap-2">
                        <span className="text-sm text-muted-foreground">{t("Net sales")}</span>
                        <span className="font-mono text-xl font-semibold tabular-nums">
                          {formatVatAmount(vatSummary.net)}
                        </span>
                      </span>
                      <span className="flex items-baseline gap-2">
                        <span className="text-sm text-muted-foreground">{t("Gross")}</span>
                        <span className="font-mono text-xl font-semibold tabular-nums">
                          {formatVatAmount(vatSummary.gross)}
                        </span>
                      </span>
                    </div>
                    {vatQuarterSwitcher}
                  </div>
                  <div className="relative -mx-4">
                    {/* Same dotted backdrop as ChartCardSurface (customer/
                        supplier detail charts). */}
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle_at_center,hsl(var(--border-strong))_1.2px,transparent_1.4px)] [background-size:16px_16px]"
                    />
                    <ValueLineBarChart
                      data={vatDailySeries.map((d) => ({ label: d.label, value: d.total }))}
                      formatValue={formatVatAmount}
                      className="relative"
                    />
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    {t("No sales recorded in this quarter.")}
                  </p>
                  {vatQuarterSwitcher}
                </div>
              )}
            </CardContent>
          </Card>

          {hasOrganization ? (
            <ReceivablesSection currency={organizationCurrency} canManage={canEdit} />
          ) : null}

          <SectionHeader
            title={t("Sales ledger")}
          />

          {hasResolvedReportsPage && sales.length === 0 ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="sales" className="h-10 w-10" />}
                  title={t("No customer sales yet")}
                  description={t("Record your first customer sale to unlock transaction history and reporting.")}
                  action={
                    canEdit ? (
                      <Button onClick={handleAddSale}>
                        <Plus className="h-4 w-4" />
                        {t("Record Sale")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <CustomerSalesReport
              customers={customers}
              sales={sales}
              loading={isLoading}
              canManage={canEdit}
              onEditSale={handleEditSale}
              onDeleteSale={handleDeleteSale}
              onSendForInvoicing={handleSendForInvoicing}
              onIssueDeliveryNote={handleIssueDeliveryNote}
            />
          )}
        </div>
      </ServicePageShell>

      {hasOrganization && canEdit ? (
        <CustomerSaleDialog
          open={saleDialog.open}
          onClose={handleCloseSaleDialog}
          sale={saleDialog.sale}
          onSave={() => {}}
        />
      ) : null}

      {hasOrganization && canEdit ? (
        <DeleteConfirmDialog
          open={deleteDialog.open}
          onCancel={() =>
            setDeleteDialog({ open: false, sale: null, customerName: null })
          }
          onConfirm={handleDeleteConfirm}
          title={t("Delete Sale")}
          description={t(
            "This action cannot be undone. The sale record will be permanently deleted.",
          )}
          itemName={
            deleteDialog.sale ? (
              <div className="space-y-1">
                <div>
                  <strong>{t("Sale ID")}:</strong>{" "}
                  {formatSaleDisplayId(deleteDialog.sale)}
                </div>
                <div>
                  <strong>{t("Customer")}:</strong>{" "}
                  {deleteDialog.customerName || t("Unknown customer")}
                </div>
              </div>
            ) : undefined
          }
          isLoading={isDeleting}
        />
      ) : null}

      {hasOrganization && canEdit && invoiceDialog.open ? (
        <InvoiceDraftDialog
          open={invoiceDialog.open}
          onClose={() => setInvoiceDialog({ open: false, sale: null })}
          title={t("Send for invoicing")}
          description={t(
            "Confirm the invoice details before generating the saved invoice snapshot.",
          )}
          sourceSummary={
            invoiceDialog.sale ? (
              <div className="space-y-1">
                <div className="font-medium">
                  {invoiceDialog.sale.customerName || t("Unknown customer")}
                </div>
                <div className="text-muted-foreground">
                  {invoiceDialog.sale.id} · €{Number(invoiceDialog.sale.amount).toFixed(2)}
                </div>
              </div>
            ) : null
          }
          sourceDetails={
            invoiceDialog.sale
              ? [
                  { label: t("Sale ID"), value: invoiceDialog.sale.id },
                  { label: t("Date"), value: invoiceDialog.sale.date || "—" },
                  {
                    label: t("Items"),
                    value: String(invoiceDialog.sale.items?.length ?? 0),
                  },
                  {
                    label: t("Amount"),
                    value: `€${Number(invoiceDialog.sale.amount).toFixed(2)}`,
                  },
                ]
              : []
          }
          onConfirm={(values) => {
            if (!invoiceDialog.sale) {
              throw new Error(t("Sale not found"));
            }
            return createCustomerSaleInvoice(invoiceDialog.sale.id, values);
          }}
        />
      ) : null}

      {hasOrganization && canEdit ? (
        <DeliveryNoteDialog
          open={deliveryDialog.open}
          onClose={() => setDeliveryDialog({ open: false, sale: null })}
          saleId={deliveryDialog.sale?.id ?? null}
          saleSummary={
            deliveryDialog.sale ? (
              <div className="space-y-1">
                <div className="font-medium">
                  {deliveryDialog.sale.customerName || t("Unknown customer")}
                </div>
                <div className="text-muted-foreground">
                  {deliveryDialog.sale.id} ·{" "}
                  {deliveryDialog.sale.items?.length ?? 0} {t("items")}
                </div>
              </div>
            ) : null
          }
        />
      ) : null}
    </>
  );
};

export default SalesService;
