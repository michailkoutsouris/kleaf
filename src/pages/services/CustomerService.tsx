import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import { Card, CardContent } from "@/components/ui/card";
import { t, getLanguage } from "@/lib/i18n";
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
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { PriceListsDialog } from "@/components/customers/PriceListsDialog";
import { Tag } from "@/components/ui/phosphor-icons";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";

type CustomerServiceMetrics = {
  totalCustomers: number;
  newThisMonth: number;
  vipCustomers: number;
  avgPurchaseValue: number;
};

const CustomerService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const [priceListsOpen, setPriceListsOpen] = useState(false);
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
    { enabled: hasOrganization },
  );
  const customers = useMemo(
    () => (customerRows ?? []).map(mapConvexCustomer).sort(customerNameSort),
    [customerRows, customerNameSort],
  );
  const hasResolvedCustomerPage = customerRows !== undefined;

  const metrics = useMemo<CustomerServiceMetrics>(() => {
    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const totalPurchaseValue = customers.reduce((sum, customer) => {
      return sum + Number(customer.average_purchase_value ?? 0);
    }, 0);
    return {
      totalCustomers: customers.length,
      newThisMonth: customers.filter((customer) =>
        String(customer.customer_since ?? "").startsWith(currentMonthPrefix),
      ).length,
      vipCustomers: customers.filter(
        (customer) => customer.customer_segment === "vip",
      ).length,
      avgPurchaseValue:
        customers.length > 0 ? totalPurchaseValue / customers.length : 0,
    };
  }, [customers]);

  // ── Handlers ───────────────────────────────────────────────────────

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat(getLanguage() === "el" ? "el-GR" : "en-US", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
    }).format(amount);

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
    canEdit ? (
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={() => setPriceListsOpen(true)}>
          <Tag className="h-4 w-4" />
          {t("Price lists")}
        </Button>
        <Button onClick={handleAddCustomer}>
          <AnimatedAddIcon />
          {t("Add Customer")}
        </Button>
      </div>
    ) : null
  );

  const showInitialSkeleton = isLoading;

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.customers}
        kicker={t("Build and maintain strong customer relationships")}
        title={t("Customers")}
        description={t(
          "Profiles, order history and sales contribution remain unchanged with clearer visual hierarchy."
        )}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={<OrganizationRequiredState description={t("Create your organization first to start building customer records and sales history.")} />}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Customers")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : metrics.totalCustomers.toLocaleString()}</span>}
              icon={Users}
            />
            <MetricTile
              title={t("New This Month")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : metrics.newThisMonth.toLocaleString()}</span>}
              icon={UserPlus}
            />
            <MetricTile
              title={t("VIP Customers")}
              value={<span className="font-mono tabular-nums">{isLoading ? "-" : metrics.vipCustomers.toLocaleString()}</span>}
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
        <div className="space-y-4 section-change">
          <SectionHeader title={t("Client book")} />
          {customerServerError && customers.length > 0 ? (
            <p className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
              {t("Showing local customer data while sync retries.")}
            </p>
          ) : null}
          {hasResolvedCustomerPage && customers.length === 0 ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="customers" className="h-10 w-10" />}
                  title={t("No customers yet")}
                  description={t(
                    "Add your first customer to start tracking relationships and sales history."
                  )}
                  action={
                    canEdit ? (
                      <Button onClick={handleAddCustomer}>
                        <Plus className="h-4 w-4" />
                        {t("Add Customer")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <CustomersTable
              customers={customers}
              onEdit={handleEditCustomer}
              onUpdate={() => {}}
              canManage={canEdit}
            />
          )}
        </div>
      </ServicePageShell>

      {hasOrganization && canEdit ? (
        <PriceListsDialog open={priceListsOpen} onClose={() => setPriceListsOpen(false)} />
      ) : null}
      {hasOrganization && canEdit ? <CustomerDialog
        open={dialogOpen}
        onClose={handleCloseDialog}
        customer={editingCustomer}
        onUpdate={() => {}}
      /> : null}
    </>
  );
};

export default CustomerService;
