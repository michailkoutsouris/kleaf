import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { businessToday, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import {
  Plus,
  AlertTriangle,
  Box,
  Upload,
  FolderOpen,
  TrendingDown,
  Truck,
} from "@/components/ui/phosphor-icons";
import {
  type InventoryItem,
  type InventoryCategory,
  type InventorySupplier,
} from "@/lib/storage";
import InventoryItemsTable from "@/components/inventory/InventoryItemsTable";
import InventoryItemDialog from "@/components/inventory/InventoryItemDialog";
import { ImportDialog, OPENING_STOCK_IMPORT } from "@/components/import/ImportDialog";
import CategoriesManager from "@/components/inventory/CategoriesManager";
import StockMovementsTable from "@/components/inventory/StockMovementsTable";
import StockAdjustmentDialog from "@/components/inventory/StockAdjustmentDialog";
import StockCountDialog from "@/components/inventory/StockCountDialog";
import { CountDueTable } from "@/components/inventory/CountDueTable";
import StockTransferDialog from "@/components/inventory/StockTransferDialog";
import { TrackingDialog } from "@/components/inventory/TrackingDialog";
import { createReplenishmentDraft } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { MetricTile } from "@/components/ui/metric-tile";
import { EmptyState } from "@/components/ui/state";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { useSetPageActions } from "@/context/PageActionsContext";
import { downloadCsv } from "@/lib/csv-export";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type InventoryPageMetrics = {
  totalItems: number;
  activeItems: number;
  lowStockItems: number;
  outOfStockItems: number;
  inventoryValue: number;
};

const InventoryService = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [replenishing, setReplenishing] = useState(false);
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | undefined>(
    undefined,
  );
  const [adjustStockDialogOpen, setAdjustStockDialogOpen] = useState(false);
  const [adjustingItem, setAdjustingItem] = useState<InventoryItem | null>(
    null,
  );
  const [countStockDialogOpen, setCountStockDialogOpen] = useState(false);
  const [countingItem, setCountingItem] = useState<InventoryItem | null>(null);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [transferringItem, setTransferringItem] = useState<InventoryItem | null>(null);
  const [movementsNonce, setMovementsNonce] = useState(0);

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Inventory");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  useEffect(() => {
    const handleAddItem = () => {
      setEditingItem(undefined);
      setItemDialogOpen(true);
    };
    window.addEventListener("korvin:add-inventory-item", handleAddItem);
    return () =>
      window.removeEventListener("korvin:add-inventory-item", handleAddItem);
  }, []);

  const inventorySupplierSort = useMemo(
    () => (left: InventorySupplier, right: InventorySupplier) =>
      left.name.localeCompare(right.name),
    [],
  );
  const inventoryCategorySort = useMemo(
    () => (left: InventoryCategory, right: InventoryCategory) => {
      const sortDelta = Number(left.sortOrder ?? 0) - Number(right.sortOrder ?? 0);
      return sortDelta !== 0 ? sortDelta : left.name.localeCompare(right.name);
    },
    [],
  );
  const inventoryItemSort = useMemo(
    () => (left: InventoryItem, right: InventoryItem) =>
      left.name.localeCompare(right.name),
    [],
  );
  // ── Server data (stale-while-revalidate) ───────────────────────────
  const {
    data: suppliersData,
    isPending: suppliersInitialLoading,
    error: supplierServerError,
  } = useRpcQuery<InventorySupplier[]>(
    api.inventory.listInventorySuppliers,
    {},
  );
  const {
    data: categoriesData,
    isPending: categoriesInitialLoading,
    error: categoryServerError,
  } = useRpcQuery<InventoryCategory[]>(
    api.inventory.listInventoryCategories,
    {},
  );
  const {
    data: itemsData,
    isPending: itemsInitialLoading,
    error: itemServerError,
  } = useRpcQuery<InventoryItem[]>(
    api.inventory.listInventoryItems,
    {},
  );

  const suppliers = useMemo(
    () => [...(suppliersData ?? [])].sort(inventorySupplierSort),
    [suppliersData, inventorySupplierSort],
  );
  const categories = useMemo(
    () => [...(categoriesData ?? [])].sort(inventoryCategorySort),
    [categoriesData, inventoryCategorySort],
  );
  const items = useMemo(
    () => [...(itemsData ?? [])].sort(inventoryItemSort),
    [itemsData, inventoryItemSort],
  );

  const inventoryInitialLoading =
    suppliersInitialLoading || categoriesInitialLoading || itemsInitialLoading;
  const hasResolvedInventoryPage =
    suppliersData !== undefined &&
    categoriesData !== undefined &&
    itemsData !== undefined;
  const inventoryServerError =
    supplierServerError || categoryServerError || itemServerError;

  // Bump movements nonce whenever items change (covers purchase order receives too)
  const itemsFingerprint = useMemo(
    () =>
      items
        .map(
          (i) => `${i.id}:${(i as any).updatedAt ?? (i as any).version ?? ""}`,
        )
        .join(","),
    [items],
  );
  useEffect(() => {
    setMovementsNonce((n) => n + 1);
  }, [itemsFingerprint]);

  const handleAddItem = () => {
    setEditingItem(undefined);
    setItemDialogOpen(true);
  };

  const handleEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setItemDialogOpen(true);
  };

  const handleCloseItemDialog = () => {
    setItemDialogOpen(false);
    setEditingItem(undefined);
  };

  const handleAdjustStock = (item: InventoryItem) => {
    setAdjustingItem(item);
    setAdjustStockDialogOpen(true);
  };

  const handleCountStock = (item: InventoryItem) => {
    setCountingItem(item);
    setCountStockDialogOpen(true);
  };

  const handleCountDueItem = (itemId: string) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (item) handleCountStock(item);
  };

  const handleCloseAdjustStock = () => {
    setAdjustStockDialogOpen(false);
    setAdjustingItem(null);
  };

  const handleCloseCountStock = () => {
    setCountStockDialogOpen(false);
    setCountingItem(null);
  };

  const handleTransferStock = (item: InventoryItem) => {
    setTransferringItem(item);
    setTransferDialogOpen(true);
  };

  const [trackingItem, setTrackingItem] = useState<InventoryItem | null>(null);
  const handleViewTracking = (item: InventoryItem) => setTrackingItem(item);

  // A link to one item's lots (Needs attention's expiring lots) opens them.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedLotsItemId = searchParams.get("lots");
  useEffect(() => {
    const linked = linkedLotsItemId ? items.find((item) => item.id === linkedLotsItemId) : undefined;
    if (!linked) return;
    setTrackingItem(linked);
    setSearchParams({}, { replace: true });
  }, [linkedLotsItemId, items, setSearchParams]);

  const handleCloseTransfer = () => {
    setTransferDialogOpen(false);
    setTransferringItem(null);
  };

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `lm-korvin-inventory-${businessToday()}.csv`,
      [
        t("SKU"),
        t("Name"),
        t("Category"),
        t("Current Stock"),
        t("Minimum Stock"),
        t("Cost Price"),
        t("Selling Price"),
      ],
      items.map((item) => [
        item.sku,
        item.name,
        item.categoryName ?? "",
        item.currentStock,
        item.minimumStock,
        Number(item.costPrice).toFixed(2),
        item.sellingPrice !== undefined && item.sellingPrice !== null
          ? Number(item.sellingPrice).toFixed(2)
          : "",
      ]),
    );
  }, [items]);

  const lowStockCount = useMemo(
    () =>
      items.filter((item) => {
        if (item.trackStock === false) return false;
        const reorderPoint = Number(
          item.reorderPoint ?? item.minimumStock ?? 0,
        );
        return Number(item.currentStock ?? 0) <= reorderPoint;
      }).length,
    [items],
  );

  const handleReplenish = useCallback(async () => {
    setReplenishing(true);
    try {
      const result = await createReplenishmentDraft();
      if (result.ordersCreated === 0) {
        toast({
          title: t("Nothing to replenish"),
          description:
            result.skipped.length > 0
              ? t("Low-stock items have no preferred supplier set.")
              : t("No items are below their reorder point."),
        });
      } else {
        toast({
          title: t("Draft purchase orders created"),
          description: `${result.ordersCreated} ${t("draft(s)")}${
            result.skipped.length > 0
              ? ` · ${result.skipped.length} ${t("skipped (no supplier)")}`
              : ""
          }`,
        });
        navigate("/operations/suppliers-orders");
      }
    } catch (error) {
      toast({
        title: t("Couldn't create replenishment orders"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setReplenishing(false);
    }
  }, [toast, navigate]);

  useSetPageActions(
    <>
      {lowStockCount > 0 ? (
        <Button
          variant="outline"
          onClick={handleReplenish}
          disabled={replenishing}
        >
          <Truck className="h-4 w-4" />
          {replenishing
            ? t("Creating…")
            : `${t("Replenish")} (${lowStockCount})`}
        </Button>
      ) : null}
      <Button variant="outline" onClick={() => setImportOpen(true)}>
        <Upload className="h-4 w-4" />
        {t("Import opening stock")}
      </Button>
      <Button onClick={handleAddItem}>
        <AnimatedAddIcon />
        {t("Add Item")}
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="!h-10 !w-10 shrink-0 grow-0 rounded-md"
        aria-label={t("Export CSV")}
        title={t("Export CSV")}
        onClick={handleExportCsv}
        disabled={items.length === 0}
      >
        <Upload className="h-4 w-4" />
      </Button>
    </>,
  );

  const metrics = useMemo<InventoryPageMetrics>(() => {
    return {
      totalItems: items.length,
      activeItems: items.filter((item) => item.status === "active").length,
      lowStockItems: items.filter((item) => {
        if (item.trackStock === false) return false;
        const reorderPoint = Number(item.reorderPoint ?? item.minimumStock ?? 0);
        return Number(item.currentStock ?? 0) <= reorderPoint;
      }).length,
      outOfStockItems: items.filter((item) => item.currentStock <= 0).length,
      inventoryValue: items.reduce((sum, item) => {
        return sum + item.currentStock * item.costPrice;
      }, 0),
    };
  }, [items]);


  const { formatAmount: formatCurrency } = useOrganizationCurrency();

  const showInitialSkeleton = inventoryInitialLoading;

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.inventory}
        kicker={t("Manage your inventory items and stock levels")}
        title={t("Inventory")}
        description={t(
          "Stock visibility, movement history and replenishment actions are preserved with clearer card grouping.",
        )}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={5}
            metricsGridClassName="grid gap-4 md:grid-cols-2 xl:grid-cols-5"
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Active Items")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.activeItems)}
                </span>
              }
              icon={Box}
            />
            <MetricTile
              title={t("Low Stock")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.lowStockItems)}
                </span>
              }
              icon={TrendingDown}
            />
            <MetricTile
              title={t("Out of Stock")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.outOfStockItems)}
                </span>
              }
              icon={AlertTriangle}
            />
            <MetricTile
              title={t("Inventory Value")}
              value={
                <span className="font-mono tabular-nums">
                  {formatCurrency(metrics.inventoryValue)}
                </span>
              }
              icon={FolderOpen}
            />
          </div>
        }
      >
        <Tabs defaultValue="items" className="space-y-4 section-change">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList macroKeys>
              <TabsTrigger value="items">
                {t("Inventory Items")} ({metrics.totalItems})
              </TabsTrigger>
              <TabsTrigger value="categories">
                {t("Categories")} ({categories.length})
              </TabsTrigger>
              <TabsTrigger value="movements">{t("Stock Movements")}</TabsTrigger>
              <TabsTrigger value="counts-due">{t("Counts due")}</TabsTrigger>
            </TabsList>
          </div>

          {inventoryServerError ? (
            <p className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
              {t("Showing local inventory data while sync retries.")}
            </p>
          ) : null}

          <TabsContent value="items" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Stock list")} />
            {hasResolvedInventoryPage && items.length === 0 ? (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    icon={<StaticModuleIcon module="inventory" className="h-10 w-10" />}
                    title={t("No inventory items yet")}
                    description={t(
                      "Create your first inventory item to start tracking stock movements.",
                    )}
                    action={
                      <Button onClick={handleAddItem}>
                        <Plus className="h-4 w-4" />
                        {t("Add Item")}
                      </Button>
                    }
                  />
                </CardContent>
              </Card>
            ) : (
              <InventoryItemsTable
                items={items}
                categories={categories}
                onEdit={handleEditItem}
                onAdjustStock={handleAdjustStock}
                onCountStock={handleCountStock}
                onTransferStock={handleTransferStock}
                onViewTracking={handleViewTracking}
                onUpdate={() => {}}
              />
            )}
          </TabsContent>

          <TabsContent value="categories" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Category tree")} />
            <CategoriesManager categories={categories} onUpdate={() => {}} />
          </TabsContent>

          <TabsContent value="movements" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Movement log")} />
            <StockMovementsTable refreshNonce={movementsNonce} />
          </TabsContent>

          <TabsContent value="counts-due" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Cycle counting")} />
            <CountDueTable onCount={handleCountDueItem} />
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <ImportDialog kind={OPENING_STOCK_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <InventoryItemDialog
        open={itemDialogOpen}
        onClose={handleCloseItemDialog}
        item={editingItem}
        categories={categories}
        availableSuppliers={suppliers}
        onUpdate={() => {}}
      />

      <StockAdjustmentDialog
        open={adjustStockDialogOpen}
        onClose={handleCloseAdjustStock}
        item={adjustingItem}
        onUpdate={() => {}}
      />

      <StockCountDialog
        open={countStockDialogOpen}
        onClose={handleCloseCountStock}
        item={countingItem}
        onUpdate={() => {}}
      />

      <TrackingDialog
        open={trackingItem !== null}
        onClose={() => setTrackingItem(null)}
        item={trackingItem}
      />

      <StockTransferDialog
        open={transferDialogOpen}
        onClose={handleCloseTransfer}
        item={transferringItem}
        onUpdate={() => {}}
      />
    </>
  );
};

export default InventoryService;
