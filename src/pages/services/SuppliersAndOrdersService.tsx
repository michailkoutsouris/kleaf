import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatNumber } from "@/lib/formats";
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
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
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
  activeOrders: number;
  receivedOrders: number;
  pendingValue: number;
};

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

  const { data: coreData, isPending: coreDataPending } = useRpcQuery<{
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
    if (next === "orders") {
      nextParams.set("tab", "orders");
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

    window.addEventListener("korvin:add-supplier", handleAddSupplier);
    window.addEventListener("korvin:add-purchase-order", handleAddOrder);

    return () => {
      window.removeEventListener("korvin:add-supplier", handleAddSupplier);
      window.removeEventListener("korvin:add-purchase-order", handleAddOrder);
    };
  }, []);

  // ── Server data (stale-while-revalidate) ───────────────────────────
  const { data: procurementData, isPending: procurementInitialLoading } =
    useRpcQuery<{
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

  const metrics = useMemo<ProcurementPageMetrics>(() => {
    const activeOrders = orders.filter((order) =>
      ["pending", "approved", "ordered", "partial"].includes(order.status),
    ).length;
    const receivedOrders = orders.filter(
      (order) => order.status === "received",
    ).length;
    const pendingValue = orders
      .filter((order) =>
        ["pending", "approved", "ordered", "partial"].includes(order.status),
      )
      .reduce((sum, order) => sum + (order.total || 0), 0);

    return {
      suppliers: suppliers.length,
      activeOrders,
      receivedOrders,
      pendingValue,
    };
  }, [orders, procurementData?.metrics, suppliers.length]);


  const { formatAmount: formatCurrency } = useOrganizationCurrency();

  // The suppliers tab needs only the supplier list, so a page-data refetch never remounts it.
  const showInitialSkeleton =
    suppliersInitialLoading || (activeTab !== "suppliers" && procurementInitialLoading);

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
        <Button
          onClick={() => {
            setEditingBill(undefined);
            setIsBillDialogOpen(true);
          }}
        >
          <AnimatedAddIcon />
          {t("Add Bill")}
        </Button>
      )}
    </>,
  );

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.suppliersOrders}
        kicker={t("Manage suppliers and purchase orders")}
        title={t("Suppliers & Orders")}
        description={t(
          "Manage your suppliers and purchase orders, and track the expenses, payments, and recurring bills that pay them — all from this page.",
        )}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Suppliers")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.suppliers)}
                </span>
              }
              icon={Factory}
            />
            <MetricTile
              title={t("Active Orders")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.activeOrders)}
                </span>
              }
              icon={Clock}
            />
            <MetricTile
              title={t("Received")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.receivedOrders)}
                </span>
              }
              icon={Mailbox}
            />
            <MetricTile
              title={t("Pending Value")}
              value={
                <span className="font-mono tabular-nums">
                  {formatCurrency(metrics.pendingValue)}
                </span>
              }
              icon={Coins}
            />
          </div>
        }
      >
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className="w-full space-y-4 section-change"
        >
          <TabsList macroKeys>
            <TabsTrigger value="suppliers">{t("Suppliers")}</TabsTrigger>
            <TabsTrigger value="orders">{t("Purchase Orders")}</TabsTrigger>
            <TabsTrigger value="bills">{t("Expenses")}</TabsTrigger>
          </TabsList>

          {supplierServerError ? (
            <p className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
              {t("Showing local supplier data while sync retries.")}
            </p>
          ) : null}

          <TabsContent value="suppliers" className="space-y-4">
            <SectionHeader
              className="pt-1"
              title={t("Directory")}
            />
            {suppliersData !== undefined && suppliers.length === 0 ? (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
                    title={t("No suppliers available yet")}
                    description={t(
                      "Add your first supplier to start building procurement workflows.",
                    )}
                    action={
                      <Button onClick={handleAddSupplier}>
                        <Plus className="h-4 w-4" />
                        {t("Add Supplier")}
                      </Button>
                    }
                  />
                </CardContent>
              </Card>
            ) : (
              <SuppliersTable
                suppliers={suppliers}
                orders={orders}
                onEdit={handleEditSupplier}
                onUpdate={() => {}}
              />
            )}
          </TabsContent>

          <TabsContent value="orders" className="space-y-4">
            <SectionHeader
              className="pt-1"
              title={t("Order book")}
            />
            {hasResolvedProcurementPage && orders.length === 0 ? (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    icon={<StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />}
                    title={t("No purchase orders yet")}
                    description={t(
                      "Create a purchase order once suppliers and items are ready.",
                    )}
                    action={
                      <Button onClick={handleAddOrder}>
                        <Plus className="h-4 w-4" />
                        {t("New Order")}
                      </Button>
                    }
                  />
                </CardContent>
              </Card>
            ) : (
              <PurchaseOrdersTable
                orders={orders}
                suppliers={suppliers}
                onEdit={handleEditOrder}
                onReceive={handleReceiveOrder}
                onUpdate={() => {}}
              />
            )}
          </TabsContent>

          {/* Expenses: header-only supplier bills (formerly the /core Bills
              tab). Rows are canonical purchase orders with no line items. */}
          <TabsContent value="bills" className="space-y-4">
            <SectionHeader
              className="pt-1"
              title={t("Expense ledger")}
            />
            <RecurringExpensesPanel suppliers={coreSuppliers} />
            <BillsTable
              bills={coreBills}
              suppliers={coreSuppliers}
              isLoading={coreDataPending}
              onEdit={(bill) => {
                setEditingBill(bill);
                setIsBillDialogOpen(true);
              }}
              onUpdate={() => {}}
            />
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
