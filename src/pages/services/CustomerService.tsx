import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Card, CardContent } from "@/components/ui/card";
import { businessDate, businessToday, formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { Plus, Users, UserPlus, Crown, TrendingUp } from "@/components/ui/phosphor-icons";
import {
  type Customer,
  mapConvexCustomer,
  type ConvexCustomerRow,
} from "@/lib/storage";
import CustomersTable from "@/components/customers/CustomersTable";
import CustomerDialog from "@/components/customers/CustomerDialog";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState, StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { PriceListsDialog } from "@/components/customers/PriceListsDialog";
import { CUSTOMER_IMPORT, ImportDialog } from "@/components/import/ImportDialog";
import { Tag, Upload } from "@/components/ui/phosphor-icons";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type CustomerServiceMetrics = {
  totalCustomers: number;
  newThisMonth: number;
  vipCustomers: number;
  avgPurchaseValue: number;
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
    const appName = "LM Korvin";
    const pageTitle = t("Customers");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ───────────────────────────
  const {
    data: customerRows,
    isPending: isLoading,
    error: customerServerError,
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
    return {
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
      <Button variant="outline" onClick={() => setPriceListsOpen(true)}>
        <Tag className="h-4 w-4" />
        {t("Price lists")}
      </Button>
      <Button variant="outline" onClick={() => setImportOpen(true)}>
        <Upload className="h-4 w-4" />
        {t("Import")}
      </Button>
      <Button onClick={handleAddCustomer}>
        <AnimatedAddIcon />
        {t("Add Customer")}
      </Button>
    </div>
  );

  const showInitialSkeleton = isLoading;

  return (
    <>
      <ServicePageShell
        // No per-module page accent: this page is on the single cobalt accent (DESIGN.md).
        kicker={t("Build and maintain strong customer relationships")}
        title={t("Customers")}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Customers")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : formatNumber(metrics.totalCustomers)}</span>}
              icon={Users}
            />
            <MetricTile
              title={t("New This Month")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : formatNumber(metrics.newThisMonth)}</span>}
              icon={UserPlus}
            />
            <MetricTile
              title={t("VIP Customers")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : formatNumber(metrics.vipCustomers)}</span>}
              icon={Crown}
            />
            <MetricTile
              title={t("Avg Purchase Value")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : formatCurrency(metrics.avgPurchaseValue)}</span>}
              icon={TrendingUp}
            />
          </div>
        }
      >
        <div className="space-y-3 section-change">
          <SectionHeader title={t("Client book")} />
          {customerServerError && customers.length > 0 ? (
            <StaleDataNotice />
          ) : null}
          {hasResolvedCustomerPage && customers.length === 0 ? (
            <Card>
              <CardContent className="py-6">
                <EmptyState
                  icon={<StaticModuleIcon module="customers" />}
                  title={t("No customers yet")}
                  description={t(
                    "Add your first customer to start tracking relationships and sales history."
                  )}
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button variant="outline" onClick={() => setImportOpen(true)}>
                        <Upload className="h-4 w-4" />
                        {t("Import")}
                      </Button>
                      <Button onClick={handleAddCustomer}>
                        <Plus className="h-4 w-4" />
                        {t("Add Customer")}
                      </Button>
                    </div>
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <CustomersTable
              customers={customers}
              onEdit={handleEditCustomer}
              onUpdate={() => {}}
            />
          )}
        </div>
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
