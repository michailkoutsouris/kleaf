import { useTileFilters } from "@/components/ui/data-table/tile-filters";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { modulePath, useLinkedRecord, useQuickCreate, useModuleTab } from "@/lib/modules";
import { useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { formatNumber, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { WarningIcon, CubeIcon, UploadIcon, FolderOpenIcon, TrendDownIcon, TruckIcon } from "@/components/ui/phosphor-icons";
import type { InventoryItem } from "./inventory-storage";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import InventoryItemsTable, { INVENTORY_ITEM_FILTERS } from "./InventoryItemsTable";
import InventoryItemDialog from "./InventoryItemDialog";
import { ImportDialog } from "@/components/import/ImportDialog";
import { OPENING_STOCK_IMPORT } from "./opening-stock-import";
import CategoriesManager from "./CategoriesManager";
import StockMovementsTable from "./StockMovementsTable";
import StockAdjustmentDialog from "./StockAdjustmentDialog";
import StockCountDialog from "./StockCountDialog";
import { CountDueTable } from "./CountDueTable";
import { PrintLabelsDialog } from "./PrintLabelsDialog";
import { ScanField } from "./ScanField";
import { sameBarcode } from "./barcode";
import StockTransferDialog from "./StockTransferDialog";
import { TrackingDialog } from "./TrackingDialog";
import { compareCategories, stockLevel, trackedNotCounted } from "./inventory-ui";
import { createReplenishmentDraft } from "@/features/purchase-orders/purchase-orders-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { Meter } from "@/components/ui/metric-charts";
import { type MetricItem, MetricTile, ofTotal, shareOfTotal } from "@/components/ui/metric-tile";
import { ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ServicePageShell } from "@/components/ServicePageShell";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { errorToast } from "@/lib/errors";
import { Count } from "@/components/ui/count";

const TabsContent = moduleTabPanel("inventory");

type InventoryPageMetrics = {
  totalItems: number;
  activeItems: number;
  lowStockItems: MetricItem[];
  outOfStockItems: number;
  inventoryValue: number;
};

const InventoryPage = () => {
  const navigate = useNavigate();
  const [replenishing, setReplenishing] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const itemDialog = useDialogTarget<InventoryItem>();
  const adjustDialog = useDialogTarget<InventoryItem>();
  const countDialog = useDialogTarget<InventoryItem>();
  const transferDialog = useDialogTarget<InventoryItem>();
  const trackingDialog = useDialogTarget<InventoryItem>();
  const labelsDialog = useDialogTarget<InventoryItem>();

  useQuickCreate({ item: itemDialog.openNew });

  const inventorySupplierSort = useMemo(
    () => (left: InventorySupplier, right: InventorySupplier) =>
      left.name.localeCompare(right.name),
    [],
  );
  const inventoryItemSort = useMemo(
    () => (left: InventoryItem, right: InventoryItem) =>
      left.name.localeCompare(right.name),
    [],
  );
  const suppliersRead = useRpcQuery(api.suppliers.listSuppliers, {});
  const categoriesRead = useRpcQuery(api.inventory.listInventoryCategories, {});
  const itemsRead = useRpcQuery(api.inventory.listInventoryItems, {});
  const { data: suppliersData } = suppliersRead;
  const { data: categoriesData } = categoriesRead;
  const { data: itemsData } = itemsRead;

  const suppliers = useMemo(
    () => [...(suppliersData ?? [])].sort(inventorySupplierSort),
    [suppliersData, inventorySupplierSort],
  );
  const categories = useMemo(
    () => [...(categoriesData ?? [])].sort(compareCategories),
    [categoriesData],
  );
  const items = useMemo(
    () => [...(itemsData ?? [])].sort(inventoryItemSort),
    [itemsData, inventoryItemSort],
  );

  const hasResolvedInventoryPage =
    suppliersData !== undefined &&
    categoriesData !== undefined &&
    itemsData !== undefined;

  // The movement log names the item each movement moved.
  const itemNames = useMemo(() => new Map(items.map((item) => [item.id, item.name])), [items]);

  const handleCountDueItem = (itemId: string) => {
    const item = items.find((candidate) => candidate.id === itemId);
    if (!item) return;
    if (!item.trackingMode) return countDialog.openEdit(item);
    // Said at the scan, not once the shelf is counted and the service refuses it.
    toast({
      title: t("Couldn't count the item"),
      description: trackedNotCounted(item),
      variant: "destructive",
      actions: [{ label: "Adjust stock", onClick: () => adjustDialog.openEdit(item) }],
    });
  };

  const scanItems = useMemo(() => items.map((item) => ({ ...item, detail: item.sku })), [items]);
  // A letter, or the 8 digits of a short EAN: fewer digits may well be a count.
  const isBarcode = (typed: string) => /\p{L}|\d{8}/u.test(typed) && items.some((item) => sameBarcode(item.barcode, typed));

  // A link to one item's lots (Needs attention's expiring lots) opens them.
  useLinkedRecord("inventory", items, (item) => item.id, trackingDialog.openEdit);

  // Low stock is the server's rule (service/src/local/stock.ts isLowStock), sent on each item.
  const lowStockCount = useMemo(() => items.filter((item) => item.lowStock).length, [items]);

  const handleReplenish = useCallback(async () => {
    setReplenishing(true);
    try {
      const result = await createReplenishmentDraft();
      if (result.ordersCreated === 0) {
        toast(
          result.skipped.length > 0
            ? {
                title: t("Nothing to replenish"),
                description: t("Low-stock items have no preferred supplier set."),
                variant: "warning",
                actions: [toastLinks.inventory()],
              }
            : {
                title: t("Nothing to replenish"),
                description: t(result.alreadyOrdered.length > 0 ? "Low-stock items are already on order." : "No items are below their reorder point."),
                variant: "info",
              },
        );
      } else {
        toast({
          title: t("Draft purchase orders created"),
          description: [
            t("{{count}} drafts", { count: result.ordersCreated }),
            result.skipped.length > 0 ? t("{{count}} skipped (no supplier)", { count: result.skipped.length }) : null,
            result.alreadyOrdered.length > 0 ? t("{{count}} already on order", { count: result.alreadyOrdered.length }) : null,
          ]
            .filter(Boolean)
            .join(" · "),
          actions: [toastLinks.orders()],
        });
        navigate(modulePath("suppliers-orders", "orders"));
      }
    } catch (error) {
      errorToast(t("Couldn't create replenishment orders"), error);
    } finally {
      setReplenishing(false);
    }
  }, [navigate]);

  // Outline buttons first, the page's one primary action last.
  useSetPageActions(
    <>
      {lowStockCount > 0 ? (
        <Button variant="ghost" onClick={handleReplenish} loading={replenishing}>
          <TruckIcon />
          {t("Replenish")} <Count>{lowStockCount}</Count>
        </Button>
      ) : null}
      <Button variant="ghost" onClick={() => setImportOpen(true)}>
        <UploadIcon />
        {t("Import opening stock")}
      </Button>
      <AddRecordButton kind="inventory_item" onClick={itemDialog.openNew} />
    </>,
  );

  const metrics = useDisplayMemo<InventoryPageMetrics>(() => {
    return {
      totalItems: items.length,
      activeItems: items.filter((item) => item.status === "active").length,
      // The items running low, the emptiest first (empty ones are the next tile).
      lowStockItems: items
        .flatMap((item) =>
          stockLevel(item) === "low"
            ? [{ item, stock: Number(item.currentStock ?? 0), minimum: Number(item.minimumStock ?? 0) }]
            : [],
        )
        .sort((left, right) => left.stock - right.stock)
        .map(({ item, stock, minimum }) => ({
          key: item.id,
          label: item.name,
          detail: t("{{stock}} (min {{min}})", { stock: formatNumber(stock), min: formatNumber(minimum) }),
        })),
      outOfStockItems: items.filter((item) => stockLevel(item) === "out").length,
      inventoryValue: items.reduce((sum, item) => {
        return sum + item.currentStock * item.costPrice;
      }, 0),
    };
  }, [items]);

  const { formatAmount: formatCurrency } = useBusinessCurrency();
  const [, setTab] = useModuleTab("inventory");
  // A tile opens the items tab with the filters it stands for.
  const tiles = useTileFilters(setTab);

  // The list recipe (DESIGN.md) on a tabbed page. Each state has one home:
  // the shell draws loading and a failed first load, the zero state invites
  // the first item, and each table owns its "no match" line.
  return (
    <>
      <ServicePageShell
        module="inventory"
        reads={[suppliersRead, categoriesRead, itemsRead]}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="progress"
              title={t("Active items")}
              value={formatNumber(metrics.activeItems)}
              unit={ofTotal(formatNumber(metrics.totalItems))}
              chart={<Meter part={metrics.activeItems} total={metrics.totalItems} />}
              icon={CubeIcon}
              onSelect={() => tiles.show(INVENTORY_ITEM_FILTERS.active, "items")}
            />
            <MetricTile
              variant="attention"
              title={t("Low stock")}
              value={formatNumber(metrics.lowStockItems.length)}
              items={metrics.lowStockItems}
              hint={shareOfTotal(metrics.lowStockItems.length, metrics.totalItems)}
              icon={TrendDownIcon}
              onSelect={() => tiles.show(INVENTORY_ITEM_FILTERS.lowStock, "items")}
            />
            <MetricTile
              variant="progress"
              title={t("Out of stock")}
              value={formatNumber(metrics.outOfStockItems)}
              unit={ofTotal(formatNumber(metrics.totalItems))}
              chart={<Meter part={metrics.outOfStockItems} total={metrics.totalItems} tone="danger" />}
              icon={WarningIcon}
              onSelect={() => tiles.show(INVENTORY_ITEM_FILTERS.outOfStock, "items")}
            />
            <MetricTile
              variant="status"
              title={t("Inventory value")}
              value={formatCurrency(metrics.inventoryValue)}
              hint={t("At cost")}
              icon={FolderOpenIcon}
              onSelect={() => tiles.show([], "items")}
            />
          </div>
        }
      >
        <ModuleTabs module="inventory" counts={{ items: metrics.totalItems, categories: categories.length }}>

          {/* The items tab has no section label: the tab already names the list. */}
          <TabsContent value="items">
            {hasResolvedInventoryPage && items.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="inventory" />}
                title={t("No inventory items yet")}
                description={t(
                  "Create your first inventory item to start tracking stock movements.",
                )}
                action={
                  <>
                    <Button variant="outline" onClick={() => setImportOpen(true)}>
                      <UploadIcon />
                      {t("Import opening stock")}
                    </Button>
                    <AddRecordButton kind="inventory_item" onClick={itemDialog.openNew} />
                  </>
                }
              />
            ) : (
              <InventoryItemsTable
                items={items}
                categories={categories}
                onEdit={itemDialog.openEdit}
                onAdjustStock={adjustDialog.openEdit}
                onCountStock={countDialog.openEdit}
                onTransferStock={transferDialog.openEdit}
                onViewTracking={trackingDialog.openEdit}
                onPrintLabels={labelsDialog.openEdit}
                filterRequest={tiles.requested("items")}
               
              />
            )}
          </TabsContent>

          {/* The categories tab's header (with its Add action) is the manager's own. */}
          <TabsContent value="categories">
            <CategoriesManager categories={categories} />
          </TabsContent>

          <TabsContent value="movements">
            <StockMovementsTable itemNames={itemNames} />
          </TabsContent>

          <TabsContent value="counts-due">
            {/* It counts any item, due or not. */}
            <ScanField
              className="max-w-sm"
              items={scanItems}
              onScan={handleCountDueItem}
              notFound={(code) => t("No stock item has the barcode {{code}}.", { code })}
            />
            <CountDueTable onCount={handleCountDueItem} />
          </TabsContent>
        </ModuleTabs>
      </ServicePageShell>

      <ImportDialog definition={OPENING_STOCK_IMPORT} open={importOpen} onClose={() => setImportOpen(false)} />
      <InventoryItemDialog
        open={itemDialog.open}
        onClose={itemDialog.close}
        item={itemDialog.record}
        availableSuppliers={suppliers}
      />

      <StockAdjustmentDialog
        open={adjustDialog.open}
        onClose={adjustDialog.close}
        item={adjustDialog.record ?? null}
      />

      <StockCountDialog
        open={countDialog.open}
        onClose={countDialog.close}
        item={countDialog.record ?? null}
        isBarcode={isBarcode}
      />

      <TrackingDialog
        open={trackingDialog.open}
        onClose={trackingDialog.close}
        item={trackingDialog.record ?? null}
      />

      <PrintLabelsDialog open={labelsDialog.open} onClose={labelsDialog.close} item={labelsDialog.record ?? null} />

      <StockTransferDialog
        open={transferDialog.open}
        onClose={transferDialog.close}
        item={transferDialog.record ?? null}
      />
    </>
  );
};

export default InventoryPage;
