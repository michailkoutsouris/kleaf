import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { businessDate, businessToday, formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { PlusIcon, UsersIcon, UserPlusIcon, CrownIcon, TrendUpIcon } from "@/components/ui/phosphor-icons";
import {
  type Customer,
  mapConvexCustomer,
  type ConvexCustomerRow,
} from "@/lib/storage";
import CustomersTable from "@/components/customers/CustomersTable";
import CustomerDialog from "@/components/customers/CustomerDialog";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { DayBars, Meter, Sparkline } from "@/components/ui/metric-charts";
import { cumulativeSeries, dailySeries, monthToDate } from "@/lib/metric-series";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { PriceListsDialog } from "@/components/customers/PriceListsDialog";
import { CUSTOMER_IMPORT, ImportDialog } from "@/components/import/ImportDialog";
import { TagIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type CustomerServiceMetrics = {
  totalCustomers: number;
  newThisMonth: number;
  vipCustomers: number;
  avgPurchaseValue: number;
  /** Customers on the books at the end of each of the last 30 days. */
  customerLevel: number[];
  /** New customers per day this month. */
  newPerDay: number[];
};

const CustomerService = () => {
  const [priceListsOpen, setPriceListsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | undefined>(
    undefined
  );
  const customerNameSort = useMemo(
    () => (left: Customer, right: Customer) =>
      // Null-safe: a record with a missing name must not throw and hang the
      // list loader (which would never resolve → permanent skeleton).
      (left.full_name ?? "").localeCompare(right.full_name ?? ""),
    [],
  );
  const customerListArgs = useMemo(() => ({}), []);

  useEffect(() => {
    const appName = "kleaf";
    const pageTitle = t("Customers");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ───────────────────────────
  const {
    data: customerRows,
    isPending: isLoading,
    error: customerServerError,
    refetch: reloadCustomers,
  } = useRpcQuery<ConvexCustomerRow[]>(
    api.customers.listCustomers,
    customerListArgs,
  );
  const customers = useMemo(
    () => (customerRows ?? []).map(mapConvexCustomer).sort(customerNameSort),
    [customerRows, customerNameSort],
  );
  const hasResolvedCustomerPage = customerRows !== undefined;

  const businessTimeZone = useBusinessTimeZone();
  const metrics = useMemo<CustomerServiceMetrics>(() => {
    const currentMonthPrefix = businessToday().slice(0, 7);
    const totalPurchaseValue = customers.reduce((sum, customer) => {
      return sum + Number(customer.average_purchase_value ?? 0);
    }, 0);
    const since = (customer: Customer) => customer.customer_since;
    return {
      customerLevel: cumulativeSeries(customers, since),
      newPerDay: monthToDate(dailySeries(customers, since)),
      totalCustomers: customers.length,
      newThisMonth: customers.filter((customer) =>
        businessDate(customer.customer_since ?? "").startsWith(currentMonthPrefix),
      ).length,
      vipCustomers: customers.filter(
        (customer) => customer.customer_segment === "vip",
      ).length,
      avgPurchaseValue:
        customers.length > 0 ? totalPurchaseValue / customers.length : 0,
    };
  }, [customers, businessTimeZone]);

  // ── Handlers ───────────────────────────────────────────────────────

  const { formatAmount: formatCurrency } = useOrganizationCurrency();
  // A tile's click filters the table below (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<ColumnFiltersState>();

  const handleAddCustomer = () => {
    setEditingCustomer(undefined);
    setDialogOpen(true);
  };

  const handleEditCustomer = (customer: Customer) => {
    setEditingCustomer(customer);
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingCustomer(undefined);
  };

  useSetPageActions(
    <div className="flex items-center gap-2">
      <Button variant="ghost" onClick={() => setPriceListsOpen(true)}>
        <TagIcon className="h-4 w-4" />
        {t("Price lists")}
      </Button>
      <Button variant="ghost" onClick={() => setImportOpen(true)}>
        <UploadIcon className="h-4 w-4" />
        {t("Import")}
      </Button>
      <Button onClick={handleAddCustomer}>
        <AnimatedAddIcon />
        {t("Add Customer")}
      </Button>
    </div>
  );

  // The list recipe (DESIGN.md): title and actions in the page head, tiles, then
  // the table with its own toolbar. Each state has one home: the shell draws
  // loading and a failed first load, the zero state invites the first record,
  // and the table owns "no match".
  return (
    <>
      <ServicePageShell
        title={t("Customers")}
        showInitialSkeleton={isLoading}
        showFatalError={Boolean(customerServerError) && !hasResolvedCustomerPage}
        onRetry={() => void reloadCustomers()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              title={t("Total Customers")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.totalCustomers)}</span>}
              hint={t("Last 30 days")}
              chart={<Sparkline values={metrics.customerLevel} />}
              icon={UsersIcon}
              onSelect={() => setFilterRequest([])}
            />
            <MetricTile
              title={t("New This Month")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.newThisMonth)}</span>}
              chart={<DayBars values={metrics.newPerDay} />}
              icon={UserPlusIcon}
            />
            <MetricTile
              variant="progress"
              title={t("VIP Customers")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.vipCustomers)}</span>}
              unit={ofTotal(formatNumber(metrics.totalCustomers))}
              chart={<Meter part={metrics.vipCustomers} total={metrics.totalCustomers} />}
              icon={CrownIcon}
              onSelect={() => setFilterRequest([{ id: "segment", value: ["vip"] }])}
            />
            <MetricTile
              variant="status"
              title={t("Avg Purchase Value")}
              value={<span className="font-mono tabular-nums">{formatCurrency(metrics.avgPurchaseValue)}</span>}
              hint={t("Per customer")}
              icon={TrendUpIcon}
            />
          </div>
        }
      >
        {customerServerError && customers.length > 0 ? <StaleDataNotice /> : null}
        {hasResolvedCustomerPage && customers.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="customers" />}
            title={t("No customers yet")}
            description={t("Add your first customer to start tracking relationships and sales history.")}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" onClick={() => setImportOpen(true)}>
                  <UploadIcon className="h-4 w-4" />
                  {t("Import")}
                </Button>
                <Button onClick={handleAddCustomer}>
                  <PlusIcon className="h-4 w-4" />
                  {t("Add Customer")}
                </Button>
              </div>
            }
          />
        ) : (
          <CustomersTable customers={customers} onEdit={handleEditCustomer} onUpdate={() => {}} filterRequest={filterRequest} />
        )}
      </ServicePageShell>

      <PriceListsDialog open={priceListsOpen} onClose={() => setPriceListsOpen(false)} />
      <ImportDialog kind={CUSTOMER_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <CustomerDialog
        open={dialogOpen}
        onClose={handleCloseDialog}
        customer={editingCustomer}
        onUpdate={() => {}}
      />
    </>
  );
};

export default CustomerService;
