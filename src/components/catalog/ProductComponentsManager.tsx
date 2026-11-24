import { useState, useEffect, useMemo, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState, LoadingState } from "@/components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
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
import {
  Plus,
  Trash2,
  Calculator,
  AlertTriangle,
  RefreshCw,
  Info,
  X,
} from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { t, getLanguage } from "@/lib/i18n";
import { useToast } from "@/hooks/use-toast";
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

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat(getLanguage() === "el" ? "el-GR" : "en-US", {
      style: "currency",
      currency: "EUR",
    }).format(amount);
  };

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
      <LoadingState density="compact" className="py-8" label={t("Loading...")} />
    );
  }

  return (
    <div className="space-y-4">
      {/* Info Banner */}
      <Card className="border-border-strong bg-secondary/70">
        <CardContent className="py-3">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 text-primary" />
            <div className="text-sm text-foreground">
              <p className="font-medium">{t("Bill of Materials (BOM)")}</p>
              <p className="text-muted-foreground">
                {t(
                  "Link inventory items as components of this product to track material costs and calculate profit margins."
                )}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Add Component Search */}
      <div className="space-y-2">
        <Label>{t("Add Component")}</Label>
        <SearchField
          placeholder={t("Search inventory items...")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onClear={() => setSearchQuery("")}
          clearLabel={t("Clear search")}
          disabled={isSaving}
        />

        {availableItems.length > 0 ? (
          <Card>
            {!searchQuery && (
              <div className="px-3 pt-2 text-xs text-muted-foreground">
                {t("Browse inventory items, or type to filter")}
              </div>
            )}
            <ScrollArea className="max-h-48">
              <div className="p-2 space-y-1">
                {availableItems.map((item) => (
                  <Button
                    key={item.id}
                    variant="ghost"
                    className="w-full justify-start text-left h-auto py-2"
                    onClick={() => handleAddComponent(item)}
                    disabled={isSaving}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className="flex flex-col items-start">
                        <span className="font-medium">{item.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {item.sku} • {formatUnitLabel(item.unit)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-medium">
                          {formatCurrency(item.costPrice)}
                        </span>
                        <div className="text-xs text-muted-foreground">
                          {t("Stock")}: {item.currentStock}
                        </div>
                      </div>
                    </div>
                  </Button>
                ))}
              </div>
            </ScrollArea>
          </Card>
        ) : searchQuery ? (
          <EmptyState
            density="compact"
            className="border-0 bg-transparent py-2"
            title={t("No inventory items found matching your search.")}
          />
        ) : (
          <EmptyState
            density="compact"
            className="border-0 bg-transparent py-2"
            title={t("No inventory items available. Add an inventory item first.")}
          />
        )}
      </div>

      {/* Components Table */}
      {components.length === 0 ? (
        <EmptyState
          icon={<StaticModuleIcon module="products-services" className="h-10 w-10" />}
          title={t("No components added yet.")}
          description={t("Search and add inventory items as components above.")}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Item")}</TableHead>
              <TableHead className="w-24">{t("Qty")}</TableHead>
              <TableHead className="w-24">{t("Unit Cost")}</TableHead>
              <TableHead className="w-24">{t("Waste %")}</TableHead>
              <TableHead className="w-28 text-right">{t("Total")}</TableHead>
              <TableHead className="w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {components.map((component) => (
              <TableRow key={component.id || component.inventoryItemId}>
                <TableCell>
                  <div>
                    <div className="font-medium">{component.itemName}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-2">
                      {component.sku && <span>{component.sku}</span>}
                      {component.unit && (
                        <Badge
                          variant="outline"
                          className="text-xs"
                        >
                          {formatUnitLabel(component.unit)}
                        </Badge>
                      )}
                      {component.currentStock !== undefined &&
                        component.currentStock <
                          component.quantityRequired && (
                          <Badge
                            variant="outline"
                            icon={AlertTriangle}
                            className="border border-destructive/30 bg-destructive/10 text-xs text-destructive"
                          >
                            {t("Low stock")}
                          </Badge>
                        )}
                    </div>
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
                  />
                </TableCell>
                <TableCell className="text-sm">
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
                  />
                </TableCell>
                <TableCell className="text-right font-medium">
                  {formatCurrency(
                    component.totalCost ||
                      component.quantityRequired *
                        component.unitCost *
                        (1 + (component.wastePercent || 0) / 100)
                  )}
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setDeleteDialog({ open: true, component })}
                    disabled={isSaving}
                    aria-label={t("Remove component")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* Cost Summary */}
      {components.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center gap-2 font-heading">
              <Calculator className="h-4 w-4" />
              {t("Cost Summary")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("Component Cost")}
                </p>
                <p className="text-lg font-semibold">
                  {formatCurrency(totalComponentCost)}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("Selling Price")}
                </p>
                <p className="text-lg font-semibold">
                  {formatCurrency(product.defaultPrice)}
                </p>
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("Gross Profit")}
                </p>
                <p
                  className={`text-lg font-semibold ${
                    product.defaultPrice - totalComponentCost >= 0
                      ? "text-foreground"
                      : "text-destructive"
                  }`}
                >
                  {formatCurrency(product.defaultPrice - totalComponentCost)}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("Profit Margin")}
                </p>
                <div className="flex items-center gap-2">
                  <p
                    className={`text-lg font-semibold ${
                      profitMargin >= 0 ? "text-foreground" : "text-destructive"
                    }`}
                  >
                    {profitMargin.toFixed(1)}%
                  </p>
                  {profitMargin < 20 && profitMargin >= 0 && (
                    <Badge
                      variant="outline"
                      icon={AlertTriangle}
                      className="bg-secondary"
                    >
                      {t("Low margin")}
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Refresh Button */}
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={loadData}
          disabled={isLoading || isSaving}
        >
          <RefreshCw
            className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`}
          />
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
              disabled={isSaving}
            >
              <Trash2 className="h-4 w-4" />
              {isSaving ? t("Removing...") : t("Remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ProductComponentsManager;
