import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Users, TrendingUp, Coins, Calculator, Download } from "@/components/ui/phosphor-icons";

import CustomerSalesReport from "@/components/reports/CustomerSalesReport";
import { ReceivablesSection, type Aging } from "@/components/reports/ReceivablesSection";
import { SaleActionsDialog } from "@/components/reports/SaleActionsDialog";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import CustomerSaleDialog from "@/components/reports/CustomerSaleDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { CompareBars, DayBars, Meter, Sparkline } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, PERIOD_LABELS, PREVIOUS_PERIOD_LABELS, seriesPeriods, type MetricView } from "@/components/ui/metric-tile";
import { DAY_PERIODS, dailySeries, type DayPeriod, monthlySeries, periodFigures } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, StaleDataNotice } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessToday, formatDate, formatNumber, useBusinessTimeZone } from "@/lib/formats";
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
import { saleDocumentKind } from "@/shared/business-documents";
import { DeliveryNoteDialog } from "@/components/invoicing/DeliveryNoteDialog";
import { FiscalDocumentsDialog } from "@/components/fiscal-documents/FiscalDocumentsDialog";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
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

const SalesService = () => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency, formatAmount: formatVatAmount } = useOrganizationCurrency();
  const [saleDialog, setSaleDialog] = useState<{
    open: boolean;
    sale?: CustomerSaleRecord;
  }>({ open: false });
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
    customerName: string | null;
  }>({ open: false, sale: null, customerName: null });
  // The sale whose rarer actions (delivery note, fiscal documents, delete) are open.
  const [actionsFor, setActionsFor] = useState<CustomerSaleRecord | null>(null);
  // The sale being deleted steps back in the table until the list is read again.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  const [deliveryDialog, setDeliveryDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
  }>({ open: false, sale: null });
  const [invoiceDialog, setInvoiceDialog] = useState<{
    open: boolean;
    sale: CustomerSaleRecord | null;
  }>({ open: false, sale: null });
  // The sale whose recorded fiscal documents are open.
  const [fiscalFor, setFiscalFor] = useState<CustomerSaleRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Sales");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const {
    data: pageData,
    isPending: isLoading,
    error: pageError,
    refetch: reloadPage,
  } = useRpcQuery<{
    customers?: Customer[];
    sales?: CustomerSaleRecord[];
    metrics?: ReportsPageMetrics;
  }>(
    api.pageData.getReportsPageData,
    {},
  );
  // What customers still owe, by age: the Receivables tab and its count.
  const {
    data: aging,
    isPending: agingLoading,
    error: agingError,
    refetch: reloadAging,
  } = useRpcQuery<Aging>(api.receivables.getAging, {});
  const owingCustomers = aging?.rows?.length ?? 0;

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
    const totals = { lines: 0, net: 0, vat: 0, gross: 0 };
    for (const sale of sales) {
      if (!sale.date) continue;
      const saleDate = new Date(sale.date);
      if (Number.isNaN(saleDate.getTime())) continue;
      if (saleDate.getFullYear() !== vatYear) continue;
      const month = saleDate.getMonth();
      if (month < startMonth || month > startMonth + 2) continue;
      // Each line's net and tax as the tax engine saved them (lineTotal is the gross).
      for (const item of sale.items ?? []) {
        totals.lines += 1;
        totals.net += Number(item.netAmount ?? item.lineTotal) || 0;
        totals.vat += Number(item.taxAmount) || 0;
        totals.gross += Number(item.lineTotal) || 0;
      }
    }
    return totals;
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
      `lm-korvin-sales-${businessToday()}.csv`,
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
    setSaleDialog({ open: true });
  }, []);

  const handleEditSale = useCallback(
    (sale: CustomerSaleRecord) => {
      setSaleDialog({ open: true, sale });
    },
    []
  );

  const handleCloseSaleDialog = useCallback(() => {
    setSaleDialog({ open: false });
  }, []);

  const handleDeleteSale = useCallback((sale: CustomerSaleRecord) => {
    setDeleteDialog({
      open: true,
      sale,
      customerName: sale.customerName?.trim() || null,
    });
  }, []);

  const handleSendForInvoicing = useCallback(
    (sale: CustomerSaleRecord) => {
      setInvoiceDialog({ open: true, sale });
    },
    [],
  );

  const handleFiscalDocuments = useCallback((sale: CustomerSaleRecord) => setFiscalFor(sale), []);

  const handleIssueDeliveryNote = useCallback(
    (sale: CustomerSaleRecord) => {
      setDeliveryDialog({ open: true, sale });
    },
    [],
  );

  const formatSaleDisplayId = useCallback((sale: CustomerSaleRecord) => {
    return sale.id;
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteDialog.sale) return;

    setIsDeleting(true);
    setPendingRowIds(new Set([deleteDialog.sale.id]));
    try {
      await deleteCustomerSale(deleteDialog.sale.id);
      toast({
        title: t("Sale deleted"),
        description: t("The customer sale has been removed successfully."),
        actions: [toastLinks.history()],
      });
      setDeleteDialog({ open: false, sale: null, customerName: null });
    } catch (error) {
      console.error("Error deleting sale:", error);
      setPendingRowIds(new Set());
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
    <>
      <Button variant="outline" onClick={handleExportCsv} disabled={sales.length === 0}>
        <Download />
        {t("Export CSV")}
      </Button>
      <Button onClick={handleAddSale}>
        <AnimatedAddIcon />
        {t("Record Sale")}
      </Button>
    </>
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

  // The tiles' periods: each sale counts on its business date.
  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const tileSeries = useMemo(() => {
    const amount = (sale: CustomerSaleRecord) => Number(sale.amount) || 0;
    return {
      revenue: dailySeries(sales, (sale) => sale.date, amount),
      count: dailySeries(sales, (sale) => sale.date),
      revenueByMonth: monthlySeries(sales, (sale) => sale.date, amount),
      countByMonth: monthlySeries(sales, (sale) => sale.date),
    };
  }, [sales, businessTimeZone]);
  const averagePeriods = Object.fromEntries(
    DAY_PERIODS.map((period) => {
      const revenue = periodFigures(tileSeries.revenue, period);
      const count = periodFigures(tileSeries.count, period);
      const average = (total: number, n: number) => (n > 0 ? total / n : 0);
      const current = average(revenue.current, count.current);
      const previous = average(revenue.previous, count.previous);
      return [
        period,
        {
          value: <span className="font-mono tabular-nums">{formatVatAmount(current)}</span>,
          hint: `${t(PREVIOUS_PERIOD_LABELS[period])} ${formatVatAmount(previous)}`,
          change: { current, previous },
          chart: <CompareBars current={current} previous={previous} labels={[t(PERIOD_LABELS[period]), t(PREVIOUS_PERIOD_LABELS[period])]} />,
        },
      ];
    }),
  ) as Record<DayPeriod, MetricView>;
  const [tab, setTab] = useState("ledger");

  const vatQuarterSwitcher = (
    <Select value={String(vatQuarter)} onValueChange={(v) => setVatQuarter(Number(v))}>
      <SelectTrigger className="w-40" aria-label={t("Quarter")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {[1, 2, 3, 4].map((quarter) => (
          <SelectItem key={quarter} value={String(quarter)}>
            {t(`Quarter ${quarter}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  // The list recipe (DESIGN.md) on a tabbed page: the ledger is what the page
  // opens on; what is owed and the quarter's tax are a tab away.
  return (
    <>
      <ServicePageShell
        title={t("Sales")}
        showInitialSkeleton={isLoading}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        showFatalError={Boolean(pageError) && !hasResolvedReportsPage}
        onRetry={() => void reloadPage()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="hero"
              title={t("Total Revenue")}
              periods={{
                all: {
                  value: <span className="font-mono tabular-nums">{formatVatAmount(metrics.totalRevenue)}</span>,
                  hint: t("By month"),
                  chart: <Sparkline values={tileSeries.revenueByMonth} />,
                },
                ...seriesPeriods(tileSeries.revenue, { format: formatVatAmount, chart: "line" }),
              }}
              icon={Coins}
              onSelect={() => setTab("ledger")}
            />
            <MetricTile
              title={t("Total Transactions")}
              periods={{
                all: {
                  value: <span className="font-mono tabular-nums">{formatNumber(metrics.totalTransactions)}</span>,
                  hint: t("By month"),
                  chart: <DayBars values={tileSeries.countByMonth.slice(-12)} />,
                },
                ...seriesPeriods(tileSeries.count, { format: (value) => formatNumber(value) }),
              }}
              icon={TrendingUp}
              onSelect={() => setTab("ledger")}
            />
            <MetricTile
              variant="compare"
              title={t("Average Transaction")}
              periods={{
                all: { value: <span className="font-mono tabular-nums">{formatVatAmount(metrics.averageTransaction)}</span> },
                ...averagePeriods,
              }}
              icon={Calculator}
            />
            <MetricTile
              variant="progress"
              title={t("Customers with Sales")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.customersWithSales)}</span>}
              unit={ofTotal(formatNumber(customers.length))}
              chart={<Meter part={metrics.customersWithSales} total={customers.length} />}
              icon={Users}
            />
          </div>
        }
      >
        <Tabs value={tab} onValueChange={setTab} className="w-full space-y-4">
          <TabsList macroKeys>
            <TabsTrigger value="ledger">{t("Sales ledger")}</TabsTrigger>
            <TabsTrigger value="receivables" className="gap-2">
              {t("Receivables")}
              {owingCustomers > 0 ? (
                <Badge variant="warning" icon={null}>
                  {formatNumber(owingCustomers)}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="tax">{t("Tax summary")}</TabsTrigger>
          </TabsList>

          {pageError && hasResolvedReportsPage ? <StaleDataNotice /> : null}

          <TabsContent value="ledger" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Transactions")} />
            {hasResolvedReportsPage && sales.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="sales" />}
                title={t("No customer sales yet")}
                description={t("Record your first customer sale to unlock transaction history and reporting.")}
                action={
                  <Button onClick={handleAddSale}>
                    <Plus />
                    {t("Record Sale")}
                  </Button>
                }
              />
            ) : (
              <CustomerSalesReport
                customers={customers}
                sales={sales}
                pendingRowIds={pendingRowIds}
                onEditSale={handleEditSale}
                onSendForInvoicing={handleSendForInvoicing}
                onMoreActions={setActionsFor}
              />
            )}
          </TabsContent>

          <TabsContent value="receivables" className="space-y-4">
            <ReceivablesSection
              aging={aging}
              loading={agingLoading}
              error={agingError && aging === undefined ? t("Please try again.") : undefined}
              onRetry={() => void reloadAging()}
              currency={organizationCurrency}
            />
          </TabsContent>

          <TabsContent value="tax" className="space-y-4">
            <SectionHeader className="pt-1" title={`${t("Collected by quarter")} · ${vatYear}`} actions={vatQuarterSwitcher} />
            {vatSummary.lines > 0 ? (
              <>
                <div className="korvin-metric-grid">
                  <MetricTile
                    variant="progress"
                    title={t("VAT collected")}
                    value={<span className="font-mono tabular-nums">{formatVatAmount(vatSummary.vat)}</span>}
                    unit={ofTotal(formatVatAmount(vatSummary.gross))}
                    chart={<Meter part={vatSummary.vat} total={vatSummary.gross} />}
                  />
                  <MetricTile
                    title={t("Net sales")}
                    value={<span className="font-mono tabular-nums">{formatVatAmount(vatSummary.net)}</span>}
                  />
                  <MetricTile
                    title={t("Gross")}
                    value={<span className="font-mono tabular-nums">{formatVatAmount(vatSummary.gross)}</span>}
                  />
                </div>
                <Card className="min-w-0">
                  <ValueLineBarChart
                    title={t("Sales by day")}
                    description={t("Tax is added up from each sale line as it was saved.")}
                    data={vatDailySeries.map((d) => ({ label: d.label, value: d.total }))}
                    formatValue={formatVatAmount}
                  />
                </Card>
              </>
            ) : (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    icon={<Calculator />}
                    title={t("No sales recorded in this quarter.")}
                    description={t("Tax is added up from each sale line as it was saved.")}
                  />
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <SaleActionsDialog
        sale={actionsFor}
        onClose={() => setActionsFor(null)}
        onDeliveryNote={handleIssueDeliveryNote}
        onFiscalDocuments={handleFiscalDocuments}
        onDelete={handleDeleteSale}
      />

      <CustomerSaleDialog
        open={saleDialog.open}
        onClose={handleCloseSaleDialog}
        sale={saleDialog.sale}
        onSave={() => {}}
      />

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

      {invoiceDialog.open ? (
        <InvoiceDraftDialog
          open={invoiceDialog.open}
          onClose={() => setInvoiceDialog({ open: false, sale: null })}
          title={t("Send for invoicing")}
          allowDraft
          documentKind={(() => {
            // The customer's type pre-selects invoice or receipt; the owner can switch it.
            const customer = customers.find((c) => c.id === invoiceDialog.sale?.customerId);
            return saleDocumentKind(customer ? { customerType: customer.customer_type, companyName: customer.company_name } : null);
          })()}
          sourceDetails={
            invoiceDialog.sale
              ? [
                  { label: t("Customer"), value: invoiceDialog.sale.customerName || t("Unknown customer") },
                  { label: t("Sale ID"), value: invoiceDialog.sale.id },
                  { label: t("Date"), value: invoiceDialog.sale.date ? formatDate(invoiceDialog.sale.date) : "—" },
                  {
                    label: t("Items"),
                    value: String(invoiceDialog.sale.items?.length ?? 0),
                  },
                  {
                    label: t("Amount"),
                    value: formatVatAmount(invoiceDialog.sale.amount),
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

      {fiscalFor ? (
        <FiscalDocumentsDialog open onClose={() => setFiscalFor(null)} target={{ saleId: fiscalFor.id }} subject={fiscalFor.id} />
      ) : null}

      {deliveryDialog.open ? (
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
