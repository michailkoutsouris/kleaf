import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { MODULES, useModuleTab, useQuickCreate } from "@/lib/modules";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { useBusiness } from "@/context/BusinessContext";
import { formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { dailySeries, monthlySeries } from "@/lib/metric-series";
import { t } from "@/lib/i18n";
import { PlusIcon, ClockIcon, CoinsIcon, FactoryIcon, MailboxIcon, UploadIcon } from "@/components/ui/phosphor-icons";
import {
  type Bill,
  type InventorySupplier,
  type PurchaseOrder,
  type InventoryItem,
  type InventoryCategory,
} from "@/lib/storage";
import SuppliersTable from "@/components/suppliers/SuppliersTable";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import { ImportDialog, SUPPLIER_IMPORT } from "@/components/import/ImportDialog";
import PurchaseOrdersTable from "@/components/purchase-orders/PurchaseOrdersTable";
import PurchaseOrderDialog from "@/components/purchase-orders/PurchaseOrderDialog";
import BillDialog from "@/components/bills/BillDialog";
import BillsTable from "@/components/bills/BillsTable";
import RecurringExpensesPanel from "@/components/bills/RecurringExpensesPanel";
import ReceiveItemsDialog from "@/components/purchase-orders/ReceiveItemsDialog";
import { DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, seriesPeriods } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { ACTIVE_PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";

type ProcurementPageMetrics = {
  suppliers: number;
  totalOrders: number;
  activeOrders: number;
  receivedOrders: number;
  /** Orders received per day (the metric series' days), and per month since the first. */
  receivedPerDay: number[];
  receivedByMonth: number[];
  /** What the open orders are worth, one total per currency. */
  pendingValue: string;
};

const SuppliersAndOrdersService = () => {
  const { timeZone } = useBusiness();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, handleTabChange] = useModuleTab("suppliers-orders");

  const {
    data: expensesData,
    isPending: expensesPending,
    error: expensesError,
    refetch: reloadExpenses,
  } = useRpcQuery<{
    suppliers?: InventorySupplier[];
    bills?: Bill[];
  }>(api.pageData.getExpensesPageData, {}, {
    enabled: activeTab === "expenses",
  });
  const bills = useMemo(() => expensesData?.bills ?? [], [expensesData?.bills]);
  const billSuppliers = useMemo(
    () => expensesData?.suppliers ?? [],
    [expensesData?.suppliers],
  );

  const [isBillDialogOpen, setIsBillDialogOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | undefined>(undefined);

  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<
    InventorySupplier | undefined
  >(undefined);

  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrder | undefined>(
    undefined,
  );
  const [receiveDialogOpen, setReceiveDialogOpen] = useState(false);
  const [receivingOrder, setReceivingOrder] = useState<PurchaseOrder | null>(
    null,
  );

  const procurementQueryArgs = useMemo(
    () => ({ includeInventoryItems: false }),
    [],
  );
  const supplierListArgs = useMemo(() => ({}), []);
  const supplierNameSort = useMemo(
    () => (left: InventorySupplier, right: InventorySupplier) =>
      left.name.localeCompare(right.name),
    [],
  );

  // The dashboard's and the palette's quick actions open these forms on arrival.
  useQuickCreate({
    supplier: () => {
      setEditingSupplier(undefined);
      setSupplierDialogOpen(true);
    },
    order: () => {
      setEditingOrder(undefined);
      setOrderDialogOpen(true);
    },
    bill: () => {
      setEditingBill(undefined);
      setIsBillDialogOpen(true);
    },
  });

  // ── Server data (stale-while-revalidate) ───────────────────────────
  const {
    data: procurementData,
    isPending: procurementInitialLoading,
    error: procurementError,
    refetch: reloadProcurement,
  } = useRpcQuery<{
      suppliers?: InventorySupplier[];
      orders?: PurchaseOrder[];
      inventoryItems?: InventoryItem[];
      metrics?: ProcurementPageMetrics;
    }>(api.pageData.getProcurementPageData, procurementQueryArgs, {
    });
  const { data: inventoryItemsForOrderDialog } = useRpcQuery<InventoryItem[]>(
    api.inventory.listInventoryItems,
    {},
    { enabled: orderDialogOpen },
  );
  // Categories power the "New inventory item" sidecar quick-add in the order dialog.
  const { data: inventoryCategoriesForOrderDialog } = useRpcQuery<
    InventoryCategory[]
  >(api.inventory.listInventoryCategories, {}, {
    enabled: orderDialogOpen,
  });
  const {
    data: suppliersData,
    isPending: suppliersInitialLoading,
    error: supplierServerError,
    refetch: reloadSuppliers,
  } = useRpcQuery<InventorySupplier[]>(
    api.inventory.listInventorySuppliers,
    supplierListArgs,
  );
  const suppliers = useMemo(
    () => [...(suppliersData ?? [])].sort(supplierNameSort),
    [suppliersData, supplierNameSort],
  );

  const orders = useMemo(
    () => (procurementData?.orders ?? []) as PurchaseOrder[],
    [procurementData?.orders],
  );
  const inventoryItems = useMemo(
    () =>
      ((inventoryItemsForOrderDialog ??
        procurementData?.inventoryItems ??
        []) as InventoryItem[]),
    [inventoryItemsForOrderDialog, procurementData?.inventoryItems],
  );
  const inventoryCategories = useMemo(
    () =>
      (inventoryCategoriesForOrderDialog ?? []) as InventoryCategory[],
    [inventoryCategoriesForOrderDialog],
  );
  const hasResolvedProcurementPage =
    procurementData !== undefined && suppliersData !== undefined;

  const handleAddSupplier = () => {
    setEditingSupplier(undefined);
    setSupplierDialogOpen(true);
  };

  const handleEditSupplier = (supplier: InventorySupplier) => {
    setEditingSupplier(supplier);
    setSupplierDialogOpen(true);
  };

  const handleCloseSupplierDialog = () => {
    setSupplierDialogOpen(false);
    setEditingSupplier(undefined);
  };

  const handleAddOrder = () => {
    setEditingOrder(undefined);
    setOrderDialogOpen(true);
  };

  const handleEditOrder = (order: PurchaseOrder) => {
    setEditingOrder(order);
    setOrderDialogOpen(true);
  };

  const handleCloseOrderDialog = () => {
    setOrderDialogOpen(false);
    setEditingOrder(undefined);
  };

  const handleReceiveOrder = (order: PurchaseOrder) => {
    setReceivingOrder(order);
    setReceiveDialogOpen(true);
  };

  const handleCloseReceiveDialog = () => {
    setReceiveDialogOpen(false);
    setReceivingOrder(null);
  };

  const { currencyCode } = useOrganizationCurrency();
  const metrics = useMemo<ProcurementPageMetrics>(() => {
    const openOrders = orders.filter((order) => ACTIVE_PURCHASE_ORDER_STATUSES.includes(order.status));
    const received = orders.filter((order) => order.status === "received");

    return {
      suppliers: suppliers.length,
      totalOrders: orders.length,
      activeOrders: openOrders.length,
      receivedOrders: received.length,
      receivedPerDay: dailySeries(received, (order) => order.receivedDate, { timeZone }),
      receivedByMonth: monthlySeries(received, (order) => order.receivedDate, { timeZone }),
      // Never added across currencies (an order keeps its supplier's).
      pendingValue: formatTotalsByCurrency(
        openOrders.map((order) => ({ amount: order.total || 0, currency: order.currency || currencyCode })),
        currencyCode,
      ),
    };
  }, [orders, suppliers.length, currencyCode, timeZone]);

  // A tile opens its tab with the filters it stands for (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<{ tab: string; filters: ColumnFiltersState }>();
  const showTab = (tab: string, filters: ColumnFiltersState) => {
    handleTabChange(tab);
    setFilterRequest({ tab, filters });
  };
  // The dashboard's Outstanding payments tile names the bill statuses it counted.
  const requestedBillStatus = searchParams.get("status");
  useEffect(() => {
    if (!requestedBillStatus) return;
    setFilterRequest({ tab: "expenses", filters: [{ id: "status", value: requestedBillStatus.split(",") }] });
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("status");
    setSearchParams(nextParams, { replace: true });
  }, [requestedBillStatus]);

  // The page's first load is the supplier list (every tab needs it); the orders
  // and the expenses load inside their own tables, so a tab never remounts.
  const showInitialSkeleton = suppliersInitialLoading;

  const handleAddBill = () => {
    setEditingBill(undefined);
    setIsBillDialogOpen(true);
  };

  useSetPageActions(
    <>
      {activeTab === "suppliers" ? (
        <>
          <Button variant="ghost" onClick={() => setImportOpen(true)}>
            <UploadIcon />
            {t("Import")}
          </Button>
          <Button onClick={handleAddSupplier}>
            <AnimatedAddIcon />
            {t("Add Supplier")}
          </Button>
        </>
      ) : activeTab === "orders" ? (
        <Button onClick={handleAddOrder}>
          <AnimatedAddIcon />
          {t("New Order")}
        </Button>
      ) : (
        <Button onClick={handleAddBill}>
          <AnimatedAddIcon />
          {t("Add Bill")}
        </Button>
      )}
    </>,
  );

  return (
    <>
      <ServicePageShell
        title={t("Suppliers & Orders")}
        state={showInitialSkeleton ? "loading" : Boolean(supplierServerError) && suppliersData === undefined ? "error" : "ready"}
        onRetry={() => void reloadSuppliers()}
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
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
        >
          <TabsList macroKeys>
            {MODULES["suppliers-orders"].tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>{t(tab.label)}</TabsTrigger>
            ))}
          </TabsList>

          {/* Stale suppliers feed every tab (orders and expenses name them), so the notice sits above the panels. */}
          {supplierServerError && suppliers.length > 0 ? <StaleDataNotice className="mt-4" /> : null}

          {/* Each tab: its label, then one home per state (DESIGN.md, "List page"):
              the zero state invites the first record, the table draws loading,
              a failed load and "no match". */}
          <TabsContent value="suppliers">
            {suppliersData !== undefined && suppliers.length === 0 ? (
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
                    <Button onClick={handleAddSupplier}>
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
                onEdit={handleEditSupplier}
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
                  <Button onClick={handleAddOrder}>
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
                onReceive={handleReceiveOrder}
                loading={procurementInitialLoading}
                error={procurementError && procurementData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadProcurement()}
                filterRequest={filterRequest?.tab === "orders" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>

          {/* Expenses: every live purchase order as a bill; an expense is named by its title. */}
          <TabsContent value="expenses">
            <RecurringExpensesPanel suppliers={billSuppliers} />
            {expensesData !== undefined && bills.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No expenses yet")}
                description={t("Record a bill when it arrives and mark it paid when you pay it.")}
                action={
                  <Button onClick={handleAddBill}>
                    <PlusIcon />
                    {t("Add Bill")}
                  </Button>
                }
              />
            ) : (
              <BillsTable
                bills={bills}
                suppliers={billSuppliers}
                isLoading={expensesPending}
                error={expensesError && expensesData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadExpenses()}
                onEdit={(bill) => {
                  setEditingBill(bill);
                  setIsBillDialogOpen(true);
                }}
                filterRequest={filterRequest?.tab === "expenses" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <BillDialog
        open={isBillDialogOpen}
        onClose={() => setIsBillDialogOpen(false)}
        bill={editingBill}
        suppliers={billSuppliers}
      />

      <ImportDialog kind={SUPPLIER_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <SupplierDialog
        open={supplierDialogOpen}
        onClose={handleCloseSupplierDialog}
        supplier={editingSupplier}
      />

      <PurchaseOrderDialog
        open={orderDialogOpen}
        onClose={handleCloseOrderDialog}
        order={editingOrder}
        suppliers={suppliers}
        inventoryItems={inventoryItems}
        categories={inventoryCategories}
      />

      <ReceiveItemsDialog
        open={receiveDialogOpen}
        onClose={handleCloseReceiveDialog}
        order={receivingOrder}
      />
    </>
  );
};

export default SuppliersAndOrdersService;
