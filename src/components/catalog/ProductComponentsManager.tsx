import { useState, useEffect, useMemo, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductPicker } from "@/components/ui/product-picker";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { FieldHint } from "@/components/ui/field";
import { FactList } from "@/components/ui/page-header";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TrashIcon, ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { useToast } from "@/hooks/use-toast";
import { retryAction } from "@/lib/toast-actions";
import { formatUnitLabel } from "@/lib/unit-options";
import {
  getProductComponents,
  addProductComponent,
  removeProductComponent,
  getInventoryItemsForProductComponents,
  type ProductInventoryComponent,
  type InventoryItem,
  type StoreCatalogItem,
} from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { Figure } from "@/components/ui/figure";

/** A component's cost with its waste, as the local service computes it (productCatalogLinks.ts). */
export const componentCost = (component: Pick<ProductInventoryComponent, "quantityRequired" | "unitCost" | "wastePercent">) =>
  component.quantityRequired * component.unitCost * (1 + (component.wastePercent || 0) / 100);

interface ProductComponentsManagerProps {
  product: StoreCatalogItem;
  onUpdate?: () => void;
}

const ProductComponentsManager = ({
  product,
  onUpdate,
}: ProductComponentsManagerProps) => {
  const { toast } = useToast();
  const [components, setComponents] = useState<ProductInventoryComponent[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    component: ProductInventoryComponent | null;
  }>({ open: false, component: null });

  // Load data
  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [componentsData, itemsData] = await Promise.all([
        getProductComponents(product.id),
        getInventoryItemsForProductComponents(),
      ]);
      setComponents(componentsData.components || []);
      setInventoryItems(itemsData);
    } catch (error) {
      console.error("Error loading components data:", error);
      toast({
        title: t("Couldn't load data"),
        description: t("Failed to load components. Please try again."),
        variant: "destructive",
        actions: [retryAction(() => void loadData())],
      });
    } finally {
      setIsLoading(false);
    }
  }, [product.id, toast]);

  useEffect(() => {
    if (product?.id) {
      loadData();
    }
  }, [product?.id, loadData]);

  const { formatAmount: formatCurrency } = useOrganizationCurrency();

  // Filter available inventory items (not already added as components)
  const availableItems = useMemo(() => {
    const addedItemIds = new Set(components.map((c) => c.inventoryItemId));
    return inventoryItems.filter((item) => !addedItemIds.has(item.id));
  }, [inventoryItems, components]);

  const handleAddComponent = async (inventoryItem: InventoryItem) => {
    setIsSaving(true);
    try {
      const newComponent = await addProductComponent(product.id, {
        inventoryItemId: inventoryItem.id,
        quantityRequired: 1,
        unitCost: inventoryItem.costPrice || 0,
        wastePercent: 0,
      });

      setComponents([...components, newComponent]);

      toast({
        title: t("Changes saved"),
        description: t("Component added successfully"),
      });
      onUpdate?.();
    } catch (error) {
      console.error("Error adding component:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to add component. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveComponent = async () => {
    if (!deleteDialog.component?.id) return;

    setIsSaving(true);
    try {
      await removeProductComponent(product.id, deleteDialog.component.id);

      const updatedComponents = components.filter(
        (c) => c.id !== deleteDialog.component?.id
      );
      setComponents(updatedComponents);

      toast({
        title: t("Changes saved"),
        description: t("Component removed successfully"),
      });
      setDeleteDialog({ open: false, component: null });
      onUpdate?.();
    } catch (error) {
      console.error("Error removing component:", error);
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to remove component. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const totalComponentCost = useMemo(() => components.reduce((sum, component) => sum + componentCost(component), 0), [components]);

  /** Typing changes the row; leaving the field saves it (one write, not one per keystroke). */
  const editComponent = (component: ProductInventoryComponent, patch: Partial<ProductInventoryComponent>) =>
    setComponents((current) =>
      current.map((row) => (row.id === component.id ? { ...row, ...patch, totalCost: componentCost({ ...row, ...patch }) } : row)),
    );

  const saveComponent = async (component: ProductInventoryComponent) => {
    if (!component.id) return;
    try {
      await addProductComponent(product.id, component);
      onUpdate?.();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: (error instanceof Error && error.message) || t("Failed to add component. Please try again."),
        variant: "destructive",
      });
      void loadData();
    }
  };

  // Calculate profit margin
  const profitMargin = useMemo(() => {
    if (totalComponentCost <= 0 || product.defaultPrice <= 0) return 0;
    return (
      ((product.defaultPrice - totalComponentCost) / product.defaultPrice) * 100
    );
  }, [product.defaultPrice, totalComponentCost]);

  if (isLoading) {
    return (
      <LinesSkeleton controls count={2} />
    );
  }

  const grossProfit = product.defaultPrice - totalComponentCost;

  return (
    // The fields here save on their own: a handled Enter tells the dialog's keys to leave Save alone.
    <div
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      <div className="grid gap-1.5">
        <ProductPicker
          label={t("Add Component")}
          items={availableItems.map((item) => ({
            id: item.id,
            name: item.name,
            code: item.sku,
            details: [formatUnitLabel(item.unit), `${t("Stock")}: ${item.currentStock}`, formatCurrency(item.costPrice)],
          }))}
          onChange={(id) => {
            const item = availableItems.find((candidate) => candidate.id === id);
            if (item) void handleAddComponent(item);
          }}
          disabled={isSaving || availableItems.length === 0}
        />
        {inventoryItems.length === 0 ? (
          <FieldHint>{t("No inventory items available. Add an inventory item first.")}</FieldHint>
        ) : null}
      </div>

      {components.length === 0 ? (
        <EmptyState
          density="compact"
          title={t("No components added yet.")}
          description={t("Search and add inventory items as components above.")}
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Item")}</TableHead>
                <TableHead className="w-24">{t("Qty")}</TableHead>
                <TableHead className="w-20">{t("Waste %")}</TableHead>
                <TableHead align="right" className="w-24">{t("Total")}</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">{t("Actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {components.map((component) => (
                <TableRow key={component.id || component.inventoryItemId}>
                  <TableCell>
                    {/* Code and unit cost under the name, so the row fits the dialog. */}
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{component.itemName}</span>
                      {component.currentStock !== undefined &&
                        component.currentStock < component.quantityRequired && (
                          <Badge tone="warning">{t("Low stock")}</Badge>
                        )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {component.sku ? <span className="font-mono">{component.sku} · </span> : null}
                      {t("Unit Cost")}: <Figure>{formatCurrency(component.unitCost)}</Figure>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={component.quantityRequired}
                      onChange={(e) => {
                        const quantityRequired = Number(e.target.value);
                        if (quantityRequired > 0) editComponent(component, { quantityRequired });
                      }}
                      onBlur={() => void saveComponent(component)}
                      className="w-20"
                      disabled={isSaving}
                      aria-label={`${t("Qty")}: ${component.itemName}${component.unit ? ` (${formatUnitLabel(component.unit)})` : ""}`}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={component.wastePercent || 0}
                      onChange={(e) => {
                        const wastePercent = Number(e.target.value);
                        if (wastePercent >= 0 && wastePercent <= 100) editComponent(component, { wastePercent });
                      }}
                      onBlur={() => void saveComponent(component)}
                      className="w-16"
                      disabled={isSaving}
                      aria-label={`${t("Waste %")}: ${component.itemName}`}
                    />
                  </TableCell>
                  <TableCell numeric className="text-xs font-medium">
                    {formatCurrency(componentCost(component))}
                  </TableCell>
                  <TableCell>
                    <DataTableIconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => setDeleteDialog({ open: true, component })}
                      disabled={isSaving}
                      aria-label={t("Remove component")}
                    >
                      <TrashIcon />
                    </DataTableIconActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="space-y-2">
            <p className="text-control font-medium text-foreground">{t("Cost Summary")}</p>
            <FactList
              items={[
                {
                  label: t("Component Cost"),
                  value: <Figure>{formatCurrency(totalComponentCost)}</Figure>,
                },
                {
                  label: t("Selling Price"),
                  value: <Figure>{formatCurrency(product.defaultPrice)}</Figure>,
                },
                {
                  label: t("Gross Profit"),
                  value: (
                    <Figure negative={grossProfit < 0}>{formatCurrency(grossProfit)}</Figure>
                  ),
                },
                {
                  label: t("Profit Margin"),
                  value: (
                    <>
                      {profitMargin < 20 && profitMargin >= 0 && (
                        <Badge tone="warning">{t("Low margin")}</Badge>
                      )}
                      <Figure negative={profitMargin < 0}>{profitMargin.toFixed(1)}%</Figure>
                    </>
                  ),
                },
              ]}
            />
          </div>
        </>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={loadData}
          disabled={isSaving}
        >
          <ArrowClockwiseIcon />
          {t("Refresh")}
        </Button>
      </div>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteDialog.open}
        onClose={() => setDeleteDialog({ open: false, component: null })}
        title={t("Remove Component?")}
        description={t("This will remove the component from this product. This action cannot be undone.")}
        destructive
        confirmLabel={t("Hold to remove")}
        confirmIcon={<TrashIcon />}
        onConfirm={handleRemoveComponent}
        loading={isSaving}
      />
    </div>
  );
};

export default ProductComponentsManager;
