import { useState, useEffect, useMemo, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { Field, FieldHint, FieldLabel } from "@/components/ui/field";
import { FactList } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Trash2, RefreshCw, X } from "@/components/ui/phosphor-icons";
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
  const [totalComponentCost, setTotalComponentCost] = useState(0);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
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
      setTotalComponentCost(componentsData.totalComponentCost || 0);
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
    let filtered = inventoryItems.filter((item) => !addedItemIds.has(item.id));

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (item) =>
          item.name.toLowerCase().includes(query) ||
          item.sku?.toLowerCase().includes(query)
      );
    }

    return filtered.slice(0, 15); // Limit results
  }, [inventoryItems, components, searchQuery]);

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

      // Recalculate total
      const newTotal = [...components, newComponent].reduce(
        (sum, c) => sum + (c.totalCost || c.quantityRequired * c.unitCost),
        0
      );
      setTotalComponentCost(newTotal);

      setSearchQuery("");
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

      // Recalculate total
      const newTotal = updatedComponents.reduce(
        (sum, c) => sum + (c.totalCost || c.quantityRequired * c.unitCost),
        0
      );
      setTotalComponentCost(newTotal);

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

  const handleQuantityChange = async (
    component: ProductInventoryComponent,
    newQuantity: number
  ) => {
    if (newQuantity <= 0 || !component.id) return;

    // Optimistic update
    const updatedComponents = components.map((c) =>
      c.id === component.id
        ? {
            ...c,
            quantityRequired: newQuantity,
            totalCost:
              newQuantity * c.unitCost * (1 + (c.wastePercent || 0) / 100),
          }
        : c
    );
    setComponents(updatedComponents);

    // Recalculate total
    const newTotal = updatedComponents.reduce(
      (sum, c) => sum + (c.totalCost || c.quantityRequired * c.unitCost),
      0
    );
    setTotalComponentCost(newTotal);

    // Save to server
    try {
      await addProductComponent(product.id, {
        ...component,
        quantityRequired: newQuantity,
      });
    } catch (error) {
      console.error("Error updating component:", error);
      // Reload on error
      loadData();
    }
  };

  const handleWasteChange = async (
    component: ProductInventoryComponent,
    newWaste: number
  ) => {
    if (newWaste < 0 || newWaste > 100 || !component.id) return;

    // Optimistic update
    const updatedComponents = components.map((c) =>
      c.id === component.id
        ? {
            ...c,
            wastePercent: newWaste,
            totalCost: c.quantityRequired * c.unitCost * (1 + newWaste / 100),
          }
        : c
    );
    setComponents(updatedComponents);

    // Recalculate total
    const newTotal = updatedComponents.reduce(
      (sum, c) => sum + (c.totalCost || c.quantityRequired * c.unitCost),
      0
    );
    setTotalComponentCost(newTotal);

    // Save to server
    try {
      await addProductComponent(product.id, {
        ...component,
        wastePercent: newWaste,
      });
    } catch (error) {
      console.error("Error updating component:", error);
      loadData();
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
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-[var(--control-h)] w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const grossProfit = product.defaultPrice - totalComponentCost;

  return (
    // The fields here save on their own: Enter must not reach the dialog's Save.
    <div
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation();
      }}
    >
      <Field>
        <FieldLabel htmlFor="component-search">{t("Add Component")}</FieldLabel>
        <SearchField
          id="component-search"
          placeholder={t("Search inventory items...")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          clearLabel={t("Clear search")}
          disabled={isSaving}
        />
        {availableItems.length > 0 ? (
          <div className="rounded-md border border-border">
            {!searchQuery && (
              <FieldHint className="px-3 pt-2">
                {t("Browse inventory items, or type to filter")}
              </FieldHint>
            )}
            <ScrollArea className="max-h-48">
              <div className="space-y-0.5 p-1">
                {availableItems.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    variant="ghost"
                    className="h-auto w-full justify-between gap-3 px-2 py-1.5 text-left"
                    onClick={() => handleAddComponent(item)}
                    disabled={isSaving}
                  >
                    <span className="min-w-0 truncate">
                      {item.name}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {item.sku} · {formatUnitLabel(item.unit)}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t("Stock")}: {item.currentStock}
                      <span className="ml-3 font-mono tabular-nums text-foreground">
                        {formatCurrency(item.costPrice)}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            </ScrollArea>
          </div>
        ) : (
          <FieldHint>
            {searchQuery
              ? t("No inventory items found matching your search.")
              : t("No inventory items available. Add an inventory item first.")}
          </FieldHint>
        )}
      </Field>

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
                <TableHead className="w-24">{t("Unit Cost")}</TableHead>
                <TableHead className="w-24">{t("Waste %")}</TableHead>
                <TableHead className="w-28 text-right">{t("Total")}</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">{t("Actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {components.map((component) => (
                <TableRow key={component.id || component.inventoryItemId}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{component.itemName}</span>
                      {component.sku ? (
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">
                          {component.sku}
                        </span>
                      ) : null}
                      {component.currentStock !== undefined &&
                        component.currentStock < component.quantityRequired && (
                          <Badge variant="warning">{t("Low stock")}</Badge>
                        )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={component.quantityRequired}
                      onChange={(e) =>
                        handleQuantityChange(component, Number(e.target.value))
                      }
                      className="w-20"
                      disabled={isSaving}
                      aria-label={`${t("Qty")}: ${component.itemName}${component.unit ? ` (${formatUnitLabel(component.unit)})` : ""}`}
                    />
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {formatCurrency(component.unitCost)}
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={component.wastePercent || 0}
                      onChange={(e) =>
                        handleWasteChange(component, Number(e.target.value))
                      }
                      className="w-16"
                      disabled={isSaving}
                      aria-label={`${t("Waste %")}: ${component.itemName}`}
                    />
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-medium tabular-nums">
                    {formatCurrency(
                      component.totalCost ||
                        component.quantityRequired *
                          component.unitCost *
                          (1 + (component.wastePercent || 0) / 100)
                    )}
                  </TableCell>
                  <TableCell>
                    <DataTableIconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => setDeleteDialog({ open: true, component })}
                      disabled={isSaving}
                      aria-label={t("Remove component")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </DataTableIconActionButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="space-y-2">
            <p className="text-[0.8125rem] font-medium text-foreground">{t("Cost Summary")}</p>
            <FactList
              items={[
                {
                  label: t("Component Cost"),
                  value: <span className="font-mono tabular-nums">{formatCurrency(totalComponentCost)}</span>,
                },
                {
                  label: t("Selling Price"),
                  value: <span className="font-mono tabular-nums">{formatCurrency(product.defaultPrice)}</span>,
                },
                {
                  label: t("Gross Profit"),
                  value: (
                    <span className={grossProfit >= 0 ? "font-mono tabular-nums" : "font-mono tabular-nums text-destructive"}>
                      {formatCurrency(grossProfit)}
                    </span>
                  ),
                },
                {
                  label: t("Profit Margin"),
                  value: (
                    <>
                      {profitMargin < 20 && profitMargin >= 0 && (
                        <Badge variant="warning">{t("Low margin")}</Badge>
                      )}
                      <span className={profitMargin >= 0 ? "font-mono tabular-nums" : "font-mono tabular-nums text-destructive"}>
                        {profitMargin.toFixed(1)}%
                      </span>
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
          <RefreshCw />
          {t("Refresh")}
        </Button>
      </div>

      {/* Delete Confirmation */}
      <AlertDialog
        open={deleteDialog.open}
        onOpenChange={(open) =>
          !open && setDeleteDialog({ open: false, component: null })
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remove Component?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This will remove the component from this product. This action cannot be undone."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRemoveComponent}
              variant="destructive"
              holdLabel={t("Hold to remove")}
              loading={isSaving}
            >
              <Trash2 className="h-4 w-4" />
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ProductComponentsManager;
