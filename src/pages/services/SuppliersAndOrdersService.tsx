import { useState, useEffect, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { dailySeries, monthlySeries } from "@/lib/metric-series";
import { formatTotalsByCurrency } from "@/shared/currency";
import { t } from "@/lib/i18n";
import {
  Plus,
  Clock,
  Coins,
  Factory,
  Mailbox,
  Upload,
} from "@/components/ui/phosphor-icons";
import {
  type Bill,
  type InventorySupplier,
  type PurchaseOrder,
  type InventoryItem,
  type InventoryCategory,
  type Supplier as CoreSupplierRow,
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
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  markInteractionStart,
  markInteractionEndSoon,
} from "@/lib/performanceMarks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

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

const OPEN_ORDER_STATUSES = ["pending", "approved", "ordered", "partial"];

const SuppliersAndOrdersService = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab =
    requestedTab === "orders" || requestedTab === "bills"
      ? requestedTab
      : "suppliers";
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (
      requestedTab === "orders" ||
      requestedTab === "suppliers" ||
      requestedTab === "bills"
    ) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  const {
    data: coreData,
    isPending: coreDataPending,
    error: coreDataError,
    refetch: reloadCoreData,
  } = useRpcQuery<{
    suppliers?: CoreSupplierRow[];
    bills?: Bill[];
  }>(api.pageData.getCorePageData, {}, {
    enabled: activeTab === "bills",
  });
  const coreBills = useMemo(() => coreData?.bills ?? [], [coreData?.bills]);
  const coreSuppliers = useMemo(
    () => coreData?.suppliers ?? [],
    [coreData?.suppliers],
  );

  const [isBillDialogOpen, setIsBillDialogOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | undefined>(undefined);

  const handleTabChange = (next: string) => {
    markInteractionStart("suppliers-orders.tab");
    setActiveTab(next);
    const nextParams = new URLSearchParams(searchParams);
    // The tab is in the address, so a reload or a link lands on it.
    if (next === "orders" || next === "bills") {
      nextParams.set("tab", next);
    } else {
      nextParams.delete("tab");
    }
    setSearchParams(nextParams, { replace: true });
    markInteractionEndSoon("suppliers-orders.tab");
  };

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

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Suppliers & Orders");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  useEffect(() => {
    const handleAddSupplier = () => {
      setEditingSupplier(undefined);
      setSupplierDialogOpen(true);
    };
    const handleAddOrder = () => {
      setEditingOrder(undefined);
      setOrderDialogOpen(true);
    };

    const handleAddBill = () => {
      setEditingBill(undefined);
      setIsBillDialogOpen(true);
    };

    window.addEventListener("korvin:add-supplier", handleAddSupplier);
    window.addEventListener("korvin:add-purchase-order", handleAddOrder);
    window.addEventListener("korvin:add-bill", handleAddBill);

    return () => {
      window.removeEventListener("korvin:add-supplier", handleAddSupplier);
      window.removeEventListener("korvin:add-purchase-order", handleAddOrder);
      window.removeEventListener("korvin:add-bill", handleAddBill);
    };
  }, []);

  // Arriving from a quick action (the dashboard's New Order or Add Bill) opens
  // that form at once; the request is then dropped so going back does not reopen it.
  const location = useLocation();
  const navigate = useNavigate();
  const requestedForm = (location.state as { create?: "order" | "bill" } | null)?.create;
  useEffect(() => {
    if (!requestedForm) return;
    if (requestedForm === "order") {
      setEditingOrder(undefined);
      setOrderDialogOpen(true);
    } else {
      setEditingBill(undefined);
      setIsBillDialogOpen(true);
    }
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [requestedForm, navigate, location.pathname, location.search]);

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
  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const metrics = useMemo<ProcurementPageMetrics>(() => {
    const openOrders = orders.filter((order) => OPEN_ORDER_STATUSES.includes(order.status));
    const received = orders.filter((order) => order.status === "received");

    return {
      suppliers: suppliers.length,
      totalOrders: orders.length,
      activeOrders: openOrders.length,
      receivedOrders: received.length,
      receivedPerDay: dailySeries(received, (order) => order.receivedDate),
      receivedByMonth: monthlySeries(received, (order) => order.receivedDate),
      // Never added across currencies (an order keeps its supplier's).
      pendingValue: formatTotalsByCurrency(
        openOrders.map((order) => ({ amount: order.total || 0, currency: order.currency || currencyCode })),
        currencyCode,
      ),
    };
  }, [orders, suppliers.length, currencyCode, businessTimeZone]);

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
    setFilterRequest({ tab: "bills", filters: [{ id: "status", value: requestedBillStatus.split(",") }] });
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
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4" />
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
        showInitialSkeleton={showInitialSkeleton}
        showFatalError={Boolean(supplierServerError) && suppliersData === undefined}
        onRetry={() => void reloadSuppliers()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="status"
              title={t("Total Suppliers")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.suppliers)}</span>}
              icon={Factory}
              onSelect={() => showTab("suppliers", [])}
            />
            <MetricTile
              variant="progress"
              title={t("Active Orders")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.activeOrders)}</span>}
              unit={ofTotal(formatNumber(metrics.totalOrders))}
              chart={<Meter part={metrics.activeOrders} total={metrics.totalOrders} />}
              icon={Clock}
              onSelect={() => showTab("orders", [{ id: "status", value: OPEN_ORDER_STATUSES }])}
            />
            <MetricTile
              title={t("Received")}
              periods={{
                all: {
                  value: <span className="font-mono tabular-nums">{formatNumber(metrics.receivedOrders)}</span>,
                  hint: t("By month"),
                  chart: <DayBars values={metrics.receivedByMonth.slice(-12)} />,
                },
                // Orders received in the period, by received date.
                ...seriesPeriods(metrics.receivedPerDay, { format: (value) => formatNumber(value) }),
              }}
              icon={Mailbox}
              onSelect={() => showTab("orders", [{ id: "status", value: ["received"] }])}
            />
            <MetricTile
              title={t("Pending Value")}
              value={<span className="font-mono tabular-nums">{metrics.pendingValue}</span>}
              icon={Coins}
              onSelect={() => showTab("orders", [{ id: "status", value: OPEN_ORDER_STATUSES }])}
            />
          </div>
        }
      >
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className="w-full space-y-4"
        >
          <TabsList macroKeys>
            <TabsTrigger value="suppliers">{t("Suppliers")}</TabsTrigger>
            <TabsTrigger value="orders">{t("Purchase Orders")}</TabsTrigger>
            <TabsTrigger value="bills">{t("Expenses")}</TabsTrigger>
          </TabsList>

          {supplierServerError && suppliers.length > 0 ? <StaleDataNotice /> : null}

          {/* Each tab: its label, then one home per state (DESIGN.md, "List page"):
              the zero state invites the first record, the table draws loading,
              a failed load and "no match". */}
          <TabsContent value="suppliers" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Directory")} />
            {suppliersData !== undefined && suppliers.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No suppliers available yet")}
                description={t("Add your first supplier to start building procurement workflows.")}
                action={
                  <>
                    <Button variant="outline" onClick={() => setImportOpen(true)}>
                      <Upload className="h-4 w-4" />
                      {t("Import")}
                    </Button>
                    <Button onClick={handleAddSupplier}>
                      <Plus className="h-4 w-4" />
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
                onUpdate={() => {}}
                filterRequest={filterRequest?.tab === "suppliers" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>

          <TabsContent value="orders" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Order book")} />
            {hasResolvedProcurementPage && orders.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No purchase orders yet")}
                description={t("Create a purchase order once suppliers and items are ready.")}
                action={
                  <Button onClick={handleAddOrder}>
                    <Plus className="h-4 w-4" />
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
                onUpdate={() => {}}
                loading={procurementInitialLoading}
                error={procurementError && procurementData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadProcurement()}
                filterRequest={filterRequest?.tab === "orders" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>

          {/* Expenses: header-only supplier bills (formerly the /core Bills
              tab). Rows are canonical purchase orders with no line items. */}
          <TabsContent value="bills" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Expense ledger")} />
            <RecurringExpensesPanel suppliers={coreSuppliers} />
            {coreData !== undefined && coreBills.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="suppliers-orders" />}
                title={t("No expenses yet")}
                description={t("Record a bill when it arrives and mark it paid when you pay it.")}
                action={
                  <Button onClick={handleAddBill}>
                    <Plus className="h-4 w-4" />
                    {t("Add Bill")}
                  </Button>
                }
              />
            ) : (
              <BillsTable
                bills={coreBills}
                suppliers={coreSuppliers}
                isLoading={coreDataPending}
                error={coreDataError && coreData === undefined ? t("Couldn't load data") : undefined}
                onRetry={() => void reloadCoreData()}
                onEdit={(bill) => {
                  setEditingBill(bill);
                  setIsBillDialogOpen(true);
                }}
                onUpdate={() => {}}
                filterRequest={filterRequest?.tab === "bills" ? filterRequest.filters : undefined}
              />
            )}
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <BillDialog
        open={isBillDialogOpen}
        onClose={() => setIsBillDialogOpen(false)}
        bill={editingBill}
        suppliers={coreSuppliers}
      />

      <ImportDialog kind={SUPPLIER_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <SupplierDialog
        open={supplierDialogOpen}
        onClose={handleCloseSupplierDialog}
        supplier={editingSupplier}
        onUpdate={() => {}}
      />

      <PurchaseOrderDialog
        open={orderDialogOpen}
        onClose={handleCloseOrderDialog}
        order={editingOrder}
        suppliers={suppliers}
        inventoryItems={inventoryItems}
        categories={inventoryCategories}
        onUpdate={() => {}}
      />

      <ReceiveItemsDialog
        open={receiveDialogOpen}
        onClose={handleCloseReceiveDialog}
        order={receivingOrder}
        onUpdate={() => {}}
      />
    </>
  );
};

export default SuppliersAndOrdersService;
