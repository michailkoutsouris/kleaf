import { LIST_MAX } from "@/shared/field-limits";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { LabelValue } from "@/components/ui/label-value";
import { NumberInput } from "@/components/ui/input";
import { ProductPicker } from "@/components/ui/product-picker";
import { Badge } from "@/components/ui/badge";
import { FieldHint } from "@/components/ui/field";
import { FactList } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state";
import { SubListEditor } from "@/components/ui/sub-list-editor";
import { ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import { useSubList } from "@/hooks/use-sub-list";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { labelValue, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { formatUnitLabel } from "@/lib/unit-options";
import { addProductComponent, removeProductComponent, type ProductInventoryComponent, type StoreCatalogItem } from "./catalog-storage";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { Figure, Code } from "@/components/ui/figure";
import { componentCost } from "@/shared/margin";
import { MarginFigure } from "@/components/ui/margin-figure";
import { inventoryPickerItem } from "@/features/inventory/inventory-picker";
import { QUANTITY_INPUT } from "@/shared/rounding";
import { PercentInput } from "@/components/ui/percent-input";
import { PERCENT } from "@/shared/rounding";
import { FIELD_LABELS } from "@/shared/field-labels";

interface ProductComponentsManagerProps {
  product: StoreCatalogItem;
}

const ProductComponentsManager = ({ product }: ProductComponentsManagerProps) => {
  const componentsQuery = useRpcQuery(api.productComponents.listProductComponents, { productId: product.id });
  const itemsQuery = useRpcQuery(api.inventory.listInventoryItems, { status: "active", limit: LIST_MAX.inventoryItems });
  const inventoryItems = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const reload = () => {
    void componentsQuery.refetch();
    void itemsQuery.refetch();
  };
  const list = useSubList<ProductInventoryComponent>({
    saved: componentsQuery.data?.components,
    save: (row) => addProductComponent(product.id, row),
    remove: (row) => removeProductComponent(product.id, row.id),
    reload,
    // The service's totalCost per row; a row being edited shows its own recomputed.
    recompute: (row) => ({ ...row, totalCost: componentCost(row) }),
  });
  const { formatAmount: formatCurrency, currencyCode } = useBusinessCurrency();

  const availableItems = useMemo(() => {
    const addedItemIds = new Set(list.rows.map((c) => c.inventoryItemId));
    return inventoryItems.filter((item) => !addedItemIds.has(item.id));
  }, [inventoryItems, list.rows]);

  const totalComponentCost = useMemo(() => list.rows.reduce((sum, component) => sum + (component.totalCost ?? 0), 0), [list.rows]);
  // Without tax, as the Profit tab counts it, and to more places than a currency's, as the stock item's dialog does.
  const { pricesIncludeTax, costsIncludeTax, lineTaxes } = useTaxSettings();
  const netPrice = lineTaxes(product.defaultPrice, pricesIncludeTax, [product.taxGroupId], 6).net;
  const netCost = list.rows.reduce(
    (sum, component) => sum + lineTaxes(component.totalCost ?? 0, costsIncludeTax, [inventoryItems.find((item) => item.id === component.inventoryItemId)?.taxGroupId], 6).net, 0);
  const grossProfit = netPrice - netCost;

  return (
    <>
      <SubListEditor
        failed={(componentsQuery.isError || itemsQuery.isError) && componentsQuery.data === undefined}
        loading={componentsQuery.isPending || itemsQuery.isPending}
        onRetry={reload}
        busy={list.busy}
        picker={
          <div className="grid gap-1.5">
            <ProductPicker
              label={t("Add component")}
              items={availableItems.map((item) => inventoryPickerItem(item, item.costPrice, currencyCode))}
              onChange={(id) => {
                const item = availableItems.find((candidate) => candidate.id === id);
                if (item) void list.add({ inventoryItemId: item.id, quantityRequired: 1, unitCost: item.costPrice || 0, wastePercent: 0 });
              }}
              disabled={list.busy || availableItems.length === 0}
            />
            {inventoryItems.length === 0 ? (
              <FieldHint>{t("No inventory items available. Add an inventory item first.")}</FieldHint>
            ) : null}
          </div>
        }
        empty={
          <EmptyState density="compact" title={t("No components added yet.")} description={t("Search and add inventory items as components above.")} />
        }
        rows={list.rows}
        rowKey={(component) => component.id || component.inventoryItemId}
        removeLabel={t("Remove component")}
        holdLabel={t("Hold to remove")}
        onRemove={(component) => void list.remove(component)}
        columns={[
          {
            header: t("Item"),
            cell: (component) => (
              <>
                {/* Code and unit cost under the name, so the row fits the dialog. */}
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium">{component.itemName}</span>
                  {component.currentStock !== undefined && component.currentStock < component.quantityRequired && (
                    <Badge tone="warning">{t("Low stock")}</Badge>
                  )}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {component.sku ? <><Code>{component.sku}</Code> · </> : null}
                  <LabelValue label={t(FIELD_LABELS.unitCost)}>
                    <Figure>{formatCurrency(component.unitCost)}</Figure>
                  </LabelValue>
                </div>
              </>
            ),
          },
          {
            header: t("Quantity"),
            className: "w-24",
            cell: (component) => (
              <NumberInput
                {...QUANTITY_INPUT}
                value={component.quantityRequired}
                onChange={(e) => {
                  const quantityRequired = Number(e.target.value);
                  if (quantityRequired > 0) list.edit(component, { quantityRequired });
                }}
                onBlur={() => void list.commit(component)}
                className="w-20"
                disabled={list.busy}
                aria-label={labelValue(t("Quantity"), `${component.itemName}${component.unit ? ` (${formatUnitLabel(component.unit)})` : ""}`)}
              />
            ),
          },
          {
            header: t("Waste"),
            className: "w-24",
            cell: (component) => (
              <PercentInput
                step="1"
                value={component.wastePercent || 0}
                onChange={(e) => {
                  const wastePercent = Number(e.target.value);
                  if (wastePercent >= PERCENT.min && wastePercent <= PERCENT.max) list.edit(component, { wastePercent });
                }}
                onBlur={() => void list.commit(component)}
                className="w-20"
                disabled={list.busy}
                aria-label={labelValue(t("Waste"), component.itemName ?? "")}
              />
            ),
          },
          {
            header: t("Total"),
            align: "right",
            className: "w-24",
            cell: (component) => <Figure className="text-xs font-medium">{formatCurrency(component.totalCost ?? 0)}</Figure>,
          },
        ]}
      >
        <div className="space-y-2">
          <p className="text-control font-medium text-foreground">{t("Cost summary")}</p>
          <FactList
            items={[
              { label: t("Component cost"), value: <Figure>{formatCurrency(totalComponentCost)}</Figure> },
              { label: t(FIELD_LABELS.sellingPrice), value: <Figure>{formatCurrency(product.defaultPrice)}</Figure> },
              { label: t("Profit per unit, without tax"), value: <Figure negative={grossProfit < 0}>{formatCurrency(grossProfit)}</Figure> },
              { label: t("Profit margin"), value: <MarginFigure price={netPrice} cost={netCost} /> },
            ]}
          />
        </div>
      </SubListEditor>

      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={reload} disabled={list.busy}>
          <ArrowClockwiseIcon />
          {t("Refresh")}
        </Button>
      </div>
    </>
  );
};

export default ProductComponentsManager;
