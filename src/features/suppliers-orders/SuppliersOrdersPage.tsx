import { useState, useMemo } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { useModuleTab, useQuickCreate, useRequestedFilters, type ModuleTabId } from "@/lib/modules";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { dailySeries, monthlySeries } from "@/lib/metric-series";
import { t } from "@/lib/i18n";
import { PlusIcon, ClockIcon, CoinsIcon, FactoryIcon, MailboxIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { billFromOrder, type BillTarget } from "./OrderPayment";
import type { InventorySupplier } from "./suppliers-storage";
import SuppliersTable from "./SuppliersTable";
import SupplierDialog from "./SupplierDialog";
import { ImportDialog } from "@/components/import/ImportDialog";
import { SUPPLIER_IMPORT } from "./supplier-import";
import PurchaseOrdersTable from "./PurchaseOrdersTable";
import PurchaseOrderDialog from "./PurchaseOrderDialog";
import BillDialog from "./BillDialog";
import BillsTable from "./BillsTable";
import RecurringExpensesPanel from "./RecurringExpensesPanel";
import ReceiveItemsDialog from "./ReceiveItemsDialog";
import { DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, seriesPeriods } from "@/components/ui/metric-tile";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ServicePageShell } from "@/components/ServicePageShell";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { ACTIVE_PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";

const TabsContent = moduleTabPanel("suppliers-orders");

const SuppliersOrdersPage = () => {
  const { timeZone } = useBusiness();
  const [activeTab, handleTabChange] = useModuleTab("suppliers-orders");

  const {
    data: expensesData,
    isPending: expensesPending,
    error: expensesError,
    refetch: reloadExpenses,
  } = useRpcQuery(api.pageData.getExpensesPageData, {}, {
    enabled: activeTab === "expenses",
  });
  const bills = useMemo(() => expensesData?.bills ?? [], [expensesData?.bills]);

  const billDialog = useDialogTarget<BillTarget>();
  const supplierDialog = useDialogTarget<InventorySupplier>();
  const [importOpen, setImportOpen] = useState(false);
  const orderDialog = useDialogTarget<PurchaseOrder>();
  const receiveDialog = useDialogTarget<PurchaseOrder>();

  const supplierNameSort = useMemo(
    () => (left: InventorySupplier, right: InventorySupplier) =>
      left.name.localeCompare(right.name),
    [],
  );

  // The dashboard's and the palette's quick actions open these forms on arrival.
  useQuickCreate({ supplier: supplierDialog.openNew, order: orderDialog.openNew, bill: billDialog.openNew });

  const {
    data: procurementData,
    isPending: procurementInitialLoading,
    error: procurementError,
    refetch: reloadProcurement,
  } = useRpcQuery(api.pageData.getProcurementPageData);
  const suppliers = useMemo(
    () => [...(procurementData?.suppliers ?? [])].sort(supplierNameSort),
    [procurementData?.suppliers, supplierNameSort],
  );

  const orders = useMemo(
    () => procurementData?.orders ?? [],
    [procurementData?.orders],
  );
  const hasResolvedProcurementPage = procurementData !== undefined;

  // The Orders tab lists expenses too; an expense always opens the bill form, from either tab.
  const handleEditOrder = (order: PurchaseOrder) => {
    if (order.kind === "expense") billDialog.openEdit(billFromOrder(order));
    else orderDialog.openEdit(order);
  };

  const { currencyCode } = useBusinessCurrency();
  // The counts and the open orders' worth are the server's; the received pictures come from the orders.
  const metrics = useMemo(() => {
    const received = orders.filter((order) => order.status === "received");
    const counts = procurementData?.metrics;
    return {
      suppliers: counts?.suppliers ?? 0,
      totalOrders: counts?.totalOrders ?? 0,
      activeOrders: counts?.activeOrders ?? 0,
      receivedOrders: counts?.receivedOrders ?? 0,
      receivedPerDay: dailySeries(received, (order) => order.receivedDate, { timeZone }),
      receivedByMonth: monthlySeries(received, (order) => order.receivedDate, { timeZone }),
      pendingValue: formatTotalsByCurrency(counts?.pendingValue ?? [], currencyCode),
    };
  }, [orders, procurementData?.metrics, currencyCode, timeZone]);

  // A tile opens its tab with the filters it stands for (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<{ tab: ModuleTabId<"suppliers-orders">; filters: ColumnFiltersState }>();
  const showTab = (tab: ModuleTabId<"suppliers-orders">, filters: ColumnFiltersState) => {
    handleTabChange(tab);
    setFilterRequest({ tab, filters });
  };
  // A link from another page (the dashboard's Outstanding payments) opens its tab filtered.
  useRequestedFilters((filters) => setFilterRequest({ tab: activeTab, filters }));

  // The page's first load is the procurement read: the suppliers every tab names,
  // the orders and their counts. The expenses load inside their own table.
  const showInitialSkeleton = procurementInitialLoading;

  useSetPageActions(
    <>
      {activeTab === "suppliers" ? (
        <>
          <Button variant="ghost" onClick={() => setImportOpen(true)}>
            <UploadIcon />
            {t("Import")}
          </Button>
          <Button onClick={supplierDialog.openNew}>
            <AnimatedAddIcon />
            {t("Add Supplier")}
          </Button>
        </>
      ) : activeTab === "orders" ? (
        <Button onClick={orderDialog.openNew}>
          <AnimatedAddIcon />
          {t("New Order")}
        </Button>
      ) : (
        <Button onClick={billDialog.openNew}>
          <AnimatedAddIcon />
          {t("Add Bill")}
        </Button>
      )}
    </>,
  );

  return (
    <>
      <ServicePageShell
        module="suppliers-orders"
        state={showInitialSkeleton ? "loading" : Boolean(procurementError) && procurementData === undefined ? "error" : "ready"}
        onRetry={() => void reloadProcurement()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="status"
              title={t("Total Suppliers")}
              value={formatNumber(metrics.suppliers)}
              icon={FactoryIcon}
              onSelect={() => showTab("suppliers", [])}
            />
            <MetricTile
              variant="progress"
              title={t("Active Orders")}
              value={formatNumber(metrics.activeOrders)}
              unit={ofTotal(formatNumber(metrics.totalOrders))}
              chart={<Meter part={metrics.activeOrders} total={metrics.totalOrders} />}
              icon={ClockIcon}
              onSelect={() => showTab("orders", [{ id: "status", value: [...ACTIVE_PURCHASE_ORDER_STATUSES] }])}
            />
            <MetricTile
              title={t("Received")}
              periods={{
                all: {
                  value: formatNumber(metrics.receivedOrders),
                  hint: t("By month"),
                  chart: <DayBars values={metrics.receivedByMonth.slice(-12)} />,
                },
                // Orders received in the period, by received date.
                ...seriesPeriods(metrics.receivedPerDay, { format: (value) => formatNumber(value) }),
              }}
              icon={MailboxIcon}
              onSelect={() => showTab("orders", [{ id: "status", value: ["received"] }])}
            />
            <MetricTile
              title={t("Pending Value")}
              value={metrics.pendingValue}
              icon={CoinsIcon}
              onSelect={() => showTab("orders", [{ id: "status", value: [...ACTIVE_PURCHASE_ORDER_STATUSES] }])}
            />
          </div>
        }
      >
        <ModuleTabs module="suppliers-orders">

          {/* Stale suppliers feed every tab (orders and expenses name them), so the notice sits above the panels. */}
          {procurementError && suppliers.length > 0 ? <StaleDataNotice className="mt-4" /> : null}

          {/* Each tab: its label, then one home per state (DESIGN.md, "List page"):
              the zero state invites the first record, the table draws loading,
              a failed load and "no match". */}
          <TabsContent value="suppliers">
            {procurementData !== undefined && suppliers.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No suppliers available yet")}
                description={t("Add your first supplier to start building procurement workflows.")}
                action={
                  <>
                    <Button variant="outline" onClick={() => setImportOpen(true)}>
                      <UploadIcon />
                      {t("Import")}
                    </Button>
                    <Button onClick={supplierDialog.openNew}>
                      <PlusIcon />
                      {t("Add Supplier")}
                    </Button>
                  </>
                }
              />
            ) : (
              <SuppliersTable
                suppliers={suppliers}
                orders={orders}
                onEdit={supplierDialog.openEdit}
                filterRequest={filterRequest?.tab === "suppliers" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>

          <TabsContent value="orders">
            {hasResolvedProcurementPage && orders.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No purchase orders yet")}
                description={t("Create a purchase order once suppliers and items are ready.")}
                action={
                  <Button onClick={orderDialog.openNew}>
                    <PlusIcon />
                    {t("New Order")}
                  </Button>
                }
              />
            ) : (
              <PurchaseOrdersTable
                orders={orders}
                suppliers={suppliers}
                onEdit={handleEditOrder}
                onReceive={receiveDialog.openEdit}
                loading={procurementInitialLoading}
                error={procurementError && procurementData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadProcurement()}
                filterRequest={filterRequest?.tab === "orders" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>

          {/* Expenses: every live purchase order as a bill; an expense is named by its title. */}
          <TabsContent value="expenses">
            <RecurringExpensesPanel />
            {expensesData !== undefined && bills.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No expenses yet")}
                description={t("Record a bill when it arrives and mark it paid when you pay it.")}
                action={
                  <Button onClick={billDialog.openNew}>
                    <PlusIcon />
                    {t("Add Bill")}
                  </Button>
                }
              />
            ) : (
              <BillsTable
                bills={bills}
                suppliers={suppliers}
                isLoading={expensesPending}
                error={expensesError && expensesData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadExpenses()}
                onEdit={billDialog.openEdit}
                filterRequest={filterRequest?.tab === "expenses" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>
        </ModuleTabs>
      </ServicePageShell>

      <BillDialog
        open={billDialog.open}
        onClose={billDialog.close}
        bill={billDialog.record}
      />

      <ImportDialog definition={SUPPLIER_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <SupplierDialog
        open={supplierDialog.open}
        onClose={supplierDialog.close}
        supplier={supplierDialog.record}
      />

      <PurchaseOrderDialog
        open={orderDialog.open}
        onClose={orderDialog.close}
        order={orderDialog.record}
      />

      <ReceiveItemsDialog
        open={receiveDialog.open}
        onClose={receiveDialog.close}
        order={receiveDialog.record ?? null}
      />
    </>
  );
};

export default SuppliersOrdersPage;
