import { useCallback, useMemo, useState } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { useQuickCreate, useModuleTab } from "@/lib/modules";
import { UsersIcon, TrendUpIcon, CoinsIcon, CalculatorIcon } from "@/components/ui/phosphor-icons";
import { LabelValue } from "@/components/ui/label-value";

import CustomerSalesReport from "./CustomerSalesReport";
import { ProfitSection } from "./ProfitSection";
import { RecurringSalesPanel } from "./RecurringSalesPanel";
import { ReceivablesSection } from "./ReceivablesSection";
import { ReturnsDialog } from "./ReturnsDialog";
import { SaleActionsMenu } from "./SaleActionsMenu";
import { PaymentsDialog } from "@/features/payments/PaymentsDialog";
import CustomerSaleDialog from "./CustomerSaleDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import SaleInvoiceDialog from "./SaleInvoiceDialog";
import {
  ServicePageShell,
} from "@/components/ServicePageShell";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { Card } from "@/components/ui/card";
import { DayBars, Meter, Sparkline } from "@/components/ui/metric-charts";
import { comparedPeriod, MetricTile, ofTotal, seriesPeriods, type MetricView } from "@/components/ui/metric-tile";
import { DAY_PERIODS, dailySeries, type DayPeriod, monthlySeries, periodFigures } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ZeroState } from "@/components/ui/state";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { CHART_DAY, businessToday, formatDate, formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { amountIn, inCurrency, type CurrencyTotal } from "@/shared/balances";
import { salesByDay } from "@/shared/sale-returns";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { deleteCustomerSale, paidSale, type CustomerSaleRecord } from "./sales-storage";
import { DeliveryNoteDialog } from "@/features/invoicing/DeliveryNoteDialog";
import { FiscalDocumentsDialog } from "@/features/invoicing/FiscalDocumentsDialog";
import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { customerOrWalkIn } from "@/lib/walk-in";

const TabsContent = moduleTabPanel("sales");

// Ordinals differ by language ("1er trimestre", "1ο Τρίμηνο"), so each quarter is its own key.
const QUARTERS = ["Quarter 1", "Quarter 2", "Quarter 3", "Quarter 4"] as const;

const SalesPage = () => {
  const { timeZone } = useBusiness();
  const { currencyCode: businessCurrency, formatAmount: formatVatAmount } = useBusinessCurrency();
  const saleDialog = useDialogTarget<CustomerSaleRecord>();
  const deliveryDialog = useDialogTarget<CustomerSaleRecord>();
  const invoiceDialog = useDialogTarget<CustomerSaleRecord>();
  // The sale whose recorded fiscal documents are open.
  const [fiscalFor, setFiscalFor] = useState<CustomerSaleRecord | null>(null);
  const [paymentsOf, setPaymentsOf] = useState<string | null>(null);
  const [returnsOf, setReturnsOf] = useState<string | null>(null);

  const pageRead = useRpcQuery(api.pageData.getReportsPageData, {});
  const { data: pageData } = pageRead;
  // What customers still owe, by age: the Receivables tab and its count.
  const {
    data: aging,
    isPending: agingLoading,
    error: agingError,
    refetch: reloadAging,
  } = useRpcQuery(api.receivables.getAging, {});
  // A customer who owes in two currencies has a row for each.
  const owingCustomers = new Set(aging?.rows?.map((row) => row.customerId)).size;

  const customers = pageData?.customers ?? [];
  const sales = useMemo(() => pageData?.sales ?? [], [pageData?.sales]);
  // The sale as it is now, not as its row was when the dialog opened.
  const paymentsFor = sales.find((sale) => sale.id === paymentsOf);
  const returnsFor = sales.find((sale) => sale.id === returnsOf);
  const hasResolvedReportsPage = pageData !== undefined;
  /** A sale's buyer as its table row names it ("" when unknown). */
  const buyerName = (sale: CustomerSaleRecord) => sale.customerName;
  const remove = useRowDelete(sales, (sale, options) => deleteCustomerSale(sale.id, options), {
    kind: "customer_sale",
    rowId: (sale) => sale.id,
    name: (sale) => buyerName(sale) || sale.id,
  });
  const askDelete = remove.ask;

  // Tax by quarter: the server adds it up over the business year.
  const vatYear = pageData?.vat.year ?? Number(businessToday(timeZone).slice(0, 4));
  const [vatQuarter, setVatQuarter] = useState<number>(
    () => Math.floor((Number(businessToday(timeZone).slice(5, 7)) - 1) / 3) + 1,
  );
  const vatSummary = pageData?.vat.quarters[vatQuarter - 1] ?? { lines: 0, net: [], vat: [], gross: [], days: [] };
  // Figures list every currency; the meter and the chart plot the business currency's.
  const totals = (amounts: CurrencyTotal[]) => formatTotalsByCurrency(amounts, businessCurrency);
  const vatInBusiness = amountIn(vatSummary.vat, businessCurrency);
  const vatDailySeries = inCurrency(vatSummary.days, businessCurrency, businessCurrency).map(({ date, total }) => ({
    label: formatDate(`${date}T00:00:00`, CHART_DAY),
    total,
  }));


  const handleAddSale = saleDialog.openNew;
  useQuickCreate({ sale: handleAddSale });


  const handleFiscalDocuments = useCallback((sale: CustomerSaleRecord) => setFiscalFor(sale), []);


  useSetPageActions(
    <>
      <AddRecordButton kind="customer_sale" onClick={handleAddSale} />
    </>
  );

  // The all-time figures are the server's.
  const metrics = pageData?.metrics ?? { customersWithSales: 0, revenue: [], totalTransactions: 0, averageTransaction: [] };

  // The tiles' periods: each sale and each return counts on its business date; amounts plot the business currency's.
  const tileSeries = useMemo(() => {
    const inBusiness = inCurrency(sales, businessCurrency, businessCurrency);
    const takings = salesByDay(inBusiness);
    return {
      revenue: dailySeries(takings, (row) => row.date, { timeZone, value: (row) => row.amount }),
      count: dailySeries(sales, (sale) => sale.date, { timeZone }),
      businessCount: dailySeries(inBusiness, (sale) => sale.date, { timeZone }),
      revenueByMonth: monthlySeries(takings, (row) => row.date, { timeZone, value: (row) => row.amount }),
      countByMonth: monthlySeries(sales, (sale) => sale.date, { timeZone }),
    };
  }, [sales, timeZone, businessCurrency]);
  const averagePeriods = Object.fromEntries(
    DAY_PERIODS.map((period) => {
      const revenue = periodFigures(tileSeries.revenue, period);
      const count = periodFigures(tileSeries.businessCount, period);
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
  const [, setTab] = useModuleTab("sales");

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

  // DESIGN.md, "List page", on a tabbed page: the ledger is what the page
  // opens on; what is owed and the quarter's tax are a tab away.
  return (
    <>
      <ServicePageShell
        module="sales"
        reads={[pageRead]}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="hero"
              title={t("Total revenue")}
              periods={{
                all: {
                  value: totals(metrics.revenue),
                  hint: t("By month"),
                  chart: <Sparkline values={tileSeries.revenueByMonth} />,
                },
                ...seriesPeriods(tileSeries.revenue, { format: formatVatAmount, chart: "line" }),
              }}
              icon={CoinsIcon}
              onSelect={() => setTab("ledger")}
            />
            <MetricTile
              title={t("Total transactions")}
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
              title={t("Average transaction")}
              periods={{
                all: { value: totals(metrics.averageTransaction) },
                ...averagePeriods,
              }}
              icon={CalculatorIcon}
            />
            <MetricTile
              variant="progress"
              title={t("Customers with sales")}
              value={formatNumber(metrics.customersWithSales)}
              unit={ofTotal(formatNumber(customers.length))}
              chart={<Meter part={metrics.customersWithSales} total={customers.length} />}
              icon={UsersIcon}
            />
          </div>
        }
      >
        <ModuleTabs module="sales" counts={{ receivables: owingCustomers > 0 ? formatNumber(owingCustomers) : undefined }}>

          <TabsContent value="ledger">
            <RecurringSalesPanel />
            {hasResolvedReportsPage && sales.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="sales" />}
                title={t("No customer sales yet")}
                description={t("Record your first customer sale to unlock transaction history and reporting.")}
                action={
                  <AddRecordButton kind="customer_sale" onClick={handleAddSale} />
                }
              />
            ) : (
              <CustomerSalesReport
                customers={customers}
                sales={sales}
                pendingRowIds={remove.pendingRowIds}
               
                onEditSale={saleDialog.openEdit}
                onSendForInvoicing={invoiceDialog.openEdit}
                moreActions={(sale) => (
                  <SaleActionsMenu
                    sale={sale}
                    onDeliveryNote={deliveryDialog.openEdit}
                    onPayments={(sale) => setPaymentsOf(sale.id)}
                    onReturns={(sale) => setReturnsOf(sale.id)}
                    onFiscalDocuments={handleFiscalDocuments}
                    onDelete={askDelete}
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
              currency={businessCurrency}
            />
          </TabsContent>

          <TabsContent value="tax">
            <SectionHeader className="pt-1" title={`${t("Collected by quarter")} · ${vatYear}`} actions={vatQuarterSwitcher} />
            {/* A quarter with only returns has figures too, below zero. */}
            {vatSummary.lines > 0 || vatSummary.days.length > 0 ? (
              <>
                <div className="kleaf-metric-grid">
                  <MetricTile
                    variant="progress"
                    title={t("VAT collected")}
                    value={totals(vatSummary.vat)}
                    // Tax below zero is no share of a total.
                    unit={vatInBusiness >= 0 ? ofTotal(totals(vatSummary.gross)) : undefined}
                    chart={vatInBusiness >= 0 ? <Meter part={vatInBusiness} total={amountIn(vatSummary.gross, businessCurrency)} /> : undefined}
                  />
                  <MetricTile
                    title={t("Net sales")}
                    value={totals(vatSummary.net)}
                  />
                  <MetricTile
                    title={t("Gross")}
                    value={totals(vatSummary.gross)}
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

          <TabsContent value="profit">
            <ProfitSection />
          </TabsContent>
        </ModuleTabs>
      </ServicePageShell>

      <CustomerSaleDialog
        open={saleDialog.open}
        onClose={saleDialog.close}
        sale={saleDialog.record}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.customer_sale.delete)}
        itemName={
          remove.pending ? (
            <div className="space-y-1">
              <div>
                <LabelValue label={<strong>{t("Sale ID")}</strong>}>{remove.pending.id}</LabelValue>
              </div>
              <div>
                <LabelValue label={<strong>{t("Customer")}</strong>}>{customerOrWalkIn(buyerName(remove.pending))}</LabelValue>
              </div>
            </div>
          ) : undefined
        }
      />

      <SaleInvoiceDialog open={invoiceDialog.open} onClose={invoiceDialog.close} sale={invoiceDialog.record} />

      {paymentsFor ? <PaymentsDialog open onClose={() => setPaymentsOf(null)} record={paidSale(paymentsFor)} /> : null}
      {returnsFor ? <ReturnsDialog open onClose={() => setReturnsOf(null)} sale={returnsFor} /> : null}

      {fiscalFor ? (
        <FiscalDocumentsDialog open onClose={() => setFiscalFor(null)} target={{ saleId: fiscalFor.id }} subject={fiscalFor.id} />
      ) : null}

      {deliveryDialog.record ? (
        <DeliveryNoteDialog
          open={deliveryDialog.open}
          onClose={deliveryDialog.close}
          saleId={deliveryDialog.record?.id ?? null}
          saleSummary={
            deliveryDialog.record ? (
              <div className="space-y-1">
                <div className="font-medium">
                  {customerOrWalkIn(buyerName(deliveryDialog.record))}
                </div>
                <div className="text-muted-foreground">
                  {deliveryDialog.record.id} ·{" "}
                  {t("{{count}} items", { count: deliveryDialog.record.items?.length ?? 0 })}
                </div>
              </div>
            ) : null
          }
        />
      ) : null}
    </>
  );
};

export default SalesPage;
