import { useMemo } from "react";
import { catalogPickerItem } from "./catalog-picker";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { EmptyState } from "@/components/ui/state";
import { Input, NumberInput } from "@/components/ui/input";
import { ProductPicker } from "@/components/ui/product-picker";
import { SubListEditor } from "@/components/ui/sub-list-editor";
import { useSubList } from "@/hooks/use-sub-list";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { labelValue, t } from "@/lib/i18n";
import { removeBundleComponent, saveBundleComponent, type ProductBundleComponent, type StoreCatalogItem } from "./catalog-storage";
import { CATALOG_ITEM_TYPE } from "./catalog-ui";
import { NOTES_MAX } from "@/shared/field-limits";
import { QUANTITY_INPUT } from "@/shared/rounding";

interface ProductBundleManagerProps {
  product: StoreCatalogItem;
}

type BundleDraft = Pick<ProductBundleComponent, "childProductId" | "quantityRequired">;

export default function ProductBundleManager({ product }: ProductBundleManagerProps) {
  const bundleQuery = useRpcQuery(api.productBundles.listBundleComponents, { productId: product.id });
  const catalogQuery = useRpcQuery(api.catalog.listCatalogItems);
  const { currencyCode } = useBusinessCurrency();
  const catalogItems = useMemo(() => catalogQuery.data ?? [], [catalogQuery.data]);
  const reload = () => {
    void bundleQuery.refetch();
    void catalogQuery.refetch();
  };
  const list = useSubList<ProductBundleComponent, BundleDraft>({
    saved: bundleQuery.data,
    save: (row) =>
      saveBundleComponent(product.id, {
        ...("id" in row ? { id: row.id, expectedVersion: row.version } : {}),
        childProductId: row.childProductId,
        quantityRequired: row.quantityRequired,
        notes: "notes" in row ? (row.notes ?? undefined) : undefined,
      }),
    remove: (row) => removeBundleComponent(product.id, row.id),
    reload,
  });

  const availableChildren = useMemo(() => {
    const existingIds = new Set(list.rows.map((component) => component.childProductId));
    return catalogItems.filter(
      (item) => item.id !== product.id && item.itemType !== "bundle" && !existingIds.has(item.id),
    );
  }, [catalogItems, list.rows, product.id]);

  return (
    <SubListEditor
      failed={(bundleQuery.isError && !bundleQuery.data) || (catalogQuery.isError && !catalogQuery.data)}
      loading={bundleQuery.isPending || catalogQuery.isPending}
      onRetry={reload}
      busy={list.busy}
      picker={
        // Picking an item adds it with a quantity of one; the quantity and note are edited in its row.
        <ProductPicker
          label={t("Add bundle item")}
          items={availableChildren.map((item) => catalogPickerItem(item, currencyCode))}
          onChange={(childProductId) => {
            if (childProductId) void list.add({ childProductId, quantityRequired: 1 });
          }}
          disabled={list.busy || availableChildren.length === 0}
        />
      }
      empty={
        <EmptyState density="compact" title={t("No bundle items yet")} description={t("Add direct child catalog items to this bundle.")} />
      }
      rows={list.rows}
      rowKey={(component) => component.id}
      removeLabel={t("Remove bundle item")}
      holdLabel={t("Hold to remove bundle item")}
      onRemove={(component) => void list.remove(component)}
      columns={[
        { header: t("Item"), cell: (component) => <span className="font-medium">{component.childProductName}</span> },
        { header: t("Type"), cell: (component) => CATALOG_ITEM_TYPE.label(component.childProductType) },
        {
          header: t("Quantity"),
          align: "right",
          cell: (component) => (
            <NumberInput
              {...QUANTITY_INPUT}
              value={component.quantityRequired}
              onChange={(event) => {
                const quantityRequired = Number(event.target.value);
                if (quantityRequired > 0) list.edit(component, { quantityRequired });
              }}
              onBlur={() => void list.commit(component)}
              className="ml-auto w-20"
              disabled={list.busy}
              aria-label={labelValue(t("Quantity"), component.childProductName)}
            />
          ),
        },
        {
          header: t("Notes"),
          cell: (component) => (
            <Input
              value={component.notes ?? ""}
              onChange={(event) => list.edit(component, { notes: event.target.value })}
              onBlur={() => void list.commit(component)}
              disabled={list.busy}
              maxLength={NOTES_MAX}
              aria-label={labelValue(t("Notes"), component.childProductName)}
            />
          ),
        },
      ]}
    />
  );
}
