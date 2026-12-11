import { useCallback, useMemo, useState } from "react";
import { useQuickCreate } from "@/lib/modules";
import { PlusIcon, UsersIcon, TrendUpIcon, CoinsIcon, CalculatorIcon, DownloadIcon } from "@/components/ui/phosphor-icons";

import { saleBuyerNames } from "@/components/customers/customer-ui";
import CustomerSalesReport from "@/components/reports/CustomerSalesReport";
import { ReceivablesSection } from "@/components/reports/ReceivablesSection";
import { SaleActionsMenu } from "@/components/reports/SaleActionsMenu";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import CustomerSaleDialog from "@/components/reports/CustomerSaleDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import {
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DayBars, Meter, Sparkline } from "@/components/ui/metric-charts";
import { comparedPeriod, MetricTile, ofTotal, seriesPeriods, type MetricView } from "@/components/ui/metric-tile";
import { DAY_PERIODS, dailySeries, type DayPeriod, monthlySeries, periodFigures } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, formatDate, formatNumber } from "@/lib/formats";
import { useTableCsv } from "@/components/ui/data-table/table-csv";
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
import { roundMoney } from "@/shared/tax-engine";

type ReportsPageMetrics = {
  customersWithSales: number;
  totalRevenue: number;
  totalTransactions: number;
  averageTransaction: number;
};

// Ordinals differ by language ("1er trimestre", "1ο Τρίμηνο"), so each quarter is its own key.
const QUARTERS = ["Quarter 1", "Quarter 2", "Quarter 3", "Quarter 4"] as const;

const SalesService = () => {
  const { timeZone } = useBusiness();
  const { currencyCode: organizationCurrency, formatAmount: formatVatAmount } = useOrganizationCurrency();
  const [saleDialog, setSaleDialog] = useState<{
    open: boolean;
    sale?: CustomerSaleRecord;
  }>({ open: false });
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
  } = useRpcQuery(api.receivables.getAging, {});
  const owingCustomers = aging?.rows?.length ?? 0;

  const customers = pageData?.customers ?? [];
  const sales = useMemo(() => pageData?.sales ?? [], [pageData?.sales]);
  const hasResolvedReportsPage = pageData !== undefined;
  /** A sale's buyer as its table row names it ("" when unknown). */
  const buyerName = (sale: CustomerSaleRecord) =>
    saleBuyerNames(sale, customers.find((customer) => customer.id === sale.customerId)).label;
  const remove = useRowDelete(sales, (sale) => deleteCustomerSale(sale.id), {
    rowId: (sale) => sale.id,
    name: (sale) => buyerName(sale) || sale.id,
  });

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
        total: roundMoney(total),
      }));
  }, [sales, vatQuarter, vatYear]);

  const csv = useTableCsv<CustomerSaleRecord>();

  const handleAddSale = useCallback(() => {
    setSaleDialog({ open: true });
  }, []);
  useQuickCreate({ sale: handleAddSale });

  const handleEditSale = useCallback(
    (sale: CustomerSaleRecord) => {
      setSaleDialog({ open: true, sale });
    },
    []
  );

  const handleCloseSaleDialog = useCallback(() => {
    setSaleDialog({ open: false });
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

  useSetPageActions(
    <>
      <Button
        variant="ghost"
        onClick={() => csv.download(`kleaf-sales-${businessToday(timeZone)}.csv`)}
        disabled={!csv.ready}
      >
        <DownloadIcon />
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
  const tileSeries = useMemo(() => {
    const amount = (sale: CustomerSaleRecord) => Number(sale.amount) || 0;
    return {
      revenue: dailySeries(sales, (sale) => sale.date, { timeZone, value: amount }),
      count: dailySeries(sales, (sale) => sale.date, { timeZone }),
      revenueByMonth: monthlySeries(sales, (sale) => sale.date, { timeZone, value: amount }),
      countByMonth: monthlySeries(sales, (sale) => sale.date, { timeZone }),
    };
  }, [sales, timeZone]);
  const averagePeriods = Object.fromEntries(
    DAY_PERIODS.map((period) => {
      const revenue = periodFigures(tileSeries.revenue, period);
      const count = periodFigures(tileSeries.count, period);
      const average = (total: number, n: number) => (n > 0 ? total / n : 0);
      return [
        period,
        comparedPeriod(
          period,
          average(revenue.current, count.current),
          average(revenue.previous, count.previous),
          formatVatAmount,
        ),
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
        {QUARTERS.map((label, index) => (
          <SelectItem key={label} value={String(index + 1)}>
            {t(label)}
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
        state={isLoading ? "loading" : Boolean(pageError) && !hasResolvedReportsPage ? "error" : "ready"}
        onRetry={() => void reloadPage()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="hero"
              title={t("Total Revenue")}
              periods={{
                all: {
                  value: formatVatAmount(metrics.totalRevenue),
                  hint: t("By month"),
                  chart: <Sparkline values={tileSeries.revenueByMonth} />,
                },
                ...seriesPeriods(tileSeries.revenue, { format: formatVatAmount, chart: "line" }),
              }}
              icon={CoinsIcon}
              onSelect={() => setTab("ledger")}
            />
            <MetricTile
              title={t("Total Transactions")}
              periods={{
                all: {
                  value: formatNumber(metrics.totalTransactions),
                  hint: t("By month"),
                  chart: <DayBars values={tileSeries.countByMonth.slice(-12)} />,
                },
                ...seriesPeriods(tileSeries.count, { format: (value) => formatNumber(value) }),
              }}
              icon={TrendUpIcon}
              onSelect={() => setTab("ledger")}
            />
            <MetricTile
              variant="compare"
              title={t("Average Transaction")}
              periods={{
                all: { value: formatVatAmount(metrics.averageTransaction) },
                ...averagePeriods,
              }}
              icon={CalculatorIcon}
            />
            <MetricTile
              variant="progress"
              title={t("Customers with Sales")}
              value={formatNumber(metrics.customersWithSales)}
              unit={ofTotal(formatNumber(customers.length))}
              chart={<Meter part={metrics.customersWithSales} total={customers.length} />}
              icon={UsersIcon}
            />
          </div>
        }
      >
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList macroKeys>
            <TabsTrigger value="ledger">{t("Sales ledger")}</TabsTrigger>
            <TabsTrigger value="receivables" className="gap-2">
              {t("Receivables")}
              {owingCustomers > 0 ? (
                <Badge tone="warning" icon={null}>
                  {formatNumber(owingCustomers)}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="tax">{t("Tax summary")}</TabsTrigger>
          </TabsList>

          {pageError && hasResolvedReportsPage ? <StaleDataNotice /> : null}

          <TabsContent value="ledger">
            {hasResolvedReportsPage && sales.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="sales" />}
                title={t("No customer sales yet")}
                description={t("Record your first customer sale to unlock transaction history and reporting.")}
                action={
                  <Button onClick={handleAddSale}>
                    <PlusIcon />
                    {t("Record Sale")}
                  </Button>
                }
              />
            ) : (
              <CustomerSalesReport
                customers={customers}
                sales={sales}
                pendingRowIds={remove.pendingRowIds}
                instanceRef={csv.ref}
                onEditSale={handleEditSale}
                onSendForInvoicing={handleSendForInvoicing}
                moreActions={(sale) => (
                  <SaleActionsMenu
                    sale={sale}
                    onDeliveryNote={handleIssueDeliveryNote}
                    onFiscalDocuments={handleFiscalDocuments}
                    onDelete={remove.ask}
                  />
                )}
              />
            )}
          </TabsContent>

          <TabsContent value="receivables">
            <ReceivablesSection
              aging={aging}
              loading={agingLoading}
              error={agingError && aging === undefined ? t("Please try again.") : undefined}
              onRetry={() => void reloadAging()}
              currency={organizationCurrency}
            />
          </TabsContent>

          <TabsContent value="tax">
            <SectionHeader className="pt-1" title={`${t("Collected by quarter")} · ${vatYear}`} actions={vatQuarterSwitcher} />
            {vatSummary.lines > 0 ? (
              <>
                <div className="kleaf-metric-grid">
                  <MetricTile
                    variant="progress"
                    title={t("VAT collected")}
                    value={formatVatAmount(vatSummary.vat)}
                    unit={ofTotal(formatVatAmount(vatSummary.gross))}
                    chart={<Meter part={vatSummary.vat} total={vatSummary.gross} />}
                  />
                  <MetricTile
                    title={t("Net sales")}
                    value={formatVatAmount(vatSummary.net)}
                  />
                  <MetricTile
                    title={t("Gross")}
                    value={formatVatAmount(vatSummary.gross)}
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
              <ZeroState
                icon={<CalculatorIcon />}
                title={t("No sales recorded in this quarter.")}
                description={t("Tax is added up from each sale line as it was saved.")}
              />
            )}
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <CustomerSaleDialog
        open={saleDialog.open}
        onClose={handleCloseSaleDialog}
        sale={saleDialog.sale}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete sale")}
        itemName={
          remove.pending ? (
            <div className="space-y-1">
              <div>
                <strong>{t("Sale ID")}:</strong>{" "}
                {formatSaleDisplayId(remove.pending)}
              </div>
              <div>
                <strong>{t("Customer")}:</strong>{" "}
                {buyerName(remove.pending) || t("Unknown customer")}
              </div>
            </div>
          ) : undefined
        }
      />

      {invoiceDialog.open ? (
        <InvoiceDraftDialog
          open={invoiceDialog.open}
          onClose={() => setInvoiceDialog({ open: false, sale: null })}
          title={t("Send for invoicing")}
          documentKind={(() => {
            // The customer's type pre-selects invoice or receipt; the owner can switch it.
            const customer = customers.find((c) => c.id === invoiceDialog.sale?.customerId);
            return saleDocumentKind(customer ? { customerType: customer.customerType, companyName: customer.companyName } : null);
          })()}
          sourceDetails={
            invoiceDialog.sale
              ? [
                  { label: t("Customer"), value: buyerName(invoiceDialog.sale) || t("Unknown customer") },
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
                  {buyerName(deliveryDialog.sale) || t("Unknown customer")}
                </div>
                <div className="text-muted-foreground">
                  {deliveryDialog.sale.id} ·{" "}
                  {deliveryDialog.sale.items?.length === 1 ? t("1 item") : t("{{count}} items", { count: deliveryDialog.sale.items?.length ?? 0 })}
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
