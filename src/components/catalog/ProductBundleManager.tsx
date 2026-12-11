import { useEffect, useMemo, useState } from "react";
import { TrashIcon } from "@/components/ui/phosphor-icons";

import { IconActionButton } from "@/components/ui/icon-action-button";
import { EmptyState } from "@/components/ui/state";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { Input, NumberInput } from "@/components/ui/input";
import { ProductPicker } from "@/components/ui/product-picker";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "@/lib/toast";
import { retryAction } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  getBundleComponents,
  getCatalogItems,
  removeBundleComponent,
  saveBundleComponent,
  type ProductBundleComponent,
  type StoreCatalogItem,
} from "@/lib/storage";
import { CATALOG_ITEM_TYPE } from "@/components/catalog/catalog-ui";

interface ProductBundleManagerProps {
  product: StoreCatalogItem;
}

export default function ProductBundleManager({
  product,
}: ProductBundleManagerProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [components, setComponents] = useState<ProductBundleComponent[]>([]);
  const [catalogItems, setCatalogItems] = useState<StoreCatalogItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setIsLoading(true);
      try {
        const [bundleRows, catalogRows] = await Promise.all([
          getBundleComponents(product.id),
          getCatalogItems(),
        ]);
        if (!cancelled) {
          setComponents(bundleRows);
          setCatalogItems(catalogRows);
        }
      } catch (error) {
        if (!cancelled) {
          toast({
            title: t("Couldn't load data"),
            description: t("Failed to load bundle items."),
            variant: "destructive",
            actions: [retryAction(() => void loadData())],
          });
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };
    void loadData();
    return () => {
      cancelled = true;
    };
  }, [product.id]);

  const availableChildren = useMemo(() => {
    const existingIds = new Set(components.map((component) => component.childProductId));
    return catalogItems.filter(
      (item) => item.id !== product.id && item.itemType !== "bundle" && !existingIds.has(item.id),
    );
  }, [catalogItems, components, product.id]);

  /** Picking an item adds it with a quantity of one, as a component is added; the quantity and note are edited in its row. */
  const save = async (component: Pick<ProductBundleComponent, "childProductId" | "quantityRequired" | "notes"> & { id?: string }) => {
    setIsSaving(true);
    try {
      const saved = await saveBundleComponent(product.id, component);
      setComponents((current) =>
        current.some((row) => row.id === saved.id)
          ? current.map((row) => (row.id === saved.id ? saved : row))
          : [...current, saved],
      );
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to add bundle item."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (component: ProductBundleComponent) => {
    setIsSaving(true);
    try {
      await removeBundleComponent(product.id, component.id);
      setComponents((current) =>
        current.filter((currentComponent) => currentComponent.id !== component.id),
      );
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to remove bundle item."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <LinesSkeleton controls count={2} />
    );
  }

  return (
    // The quantities and notes save as they are left: a handled Enter tells the dialog's keys to leave Save alone.
    <div
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      <ProductPicker
        label={t("Add bundle item")}
        items={availableChildren.map((item) => ({
          id: item.id,
          name: item.customName,
          details: [item.categoryLabel],
        }))}
        onChange={(childProductId) => {
          if (childProductId) void save({ childProductId, quantityRequired: 1 });
        }}
        disabled={isSaving || availableChildren.length === 0}
      />

      {components.length === 0 ? (
        <EmptyState
          density="compact"
          title={t("No bundle items yet")}
          description={t("Add direct child catalog items to this bundle.")}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Item")}</TableHead>
              <TableHead>{t("Type")}</TableHead>
              <TableHead align="right">{t("Quantity")}</TableHead>
              <TableHead>{t("Notes")}</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">{t("Actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {components.map((component) => (
              <TableRow key={component.id}>
                <TableCell className="font-medium">{component.childProductName}</TableCell>
                <TableCell>{CATALOG_ITEM_TYPE.label(component.childProductType)}</TableCell>
                <TableCell>
                  <NumberInput
                    min="0.001"
                    step="0.001"
                    value={component.quantityRequired}
                    onChange={(event) => {
                      const quantityRequired = Number(event.target.value);
                      if (quantityRequired > 0)
                        setComponents((current) => current.map((row) => (row.id === component.id ? { ...row, quantityRequired } : row)));
                    }}
                    onBlur={() => void save(component)}
                    className="ml-auto w-20"
                    disabled={isSaving}
                    aria-label={`${t("Quantity")}: ${component.childProductName}`}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    value={component.notes ?? ""}
                    onChange={(event) => {
                      const notes = event.target.value;
                      setComponents((current) => current.map((row) => (row.id === component.id ? { ...row, notes } : row)));
                    }}
                    onBlur={() => void save(component)}
                    disabled={isSaving}
                    aria-label={`${t("Notes")}: ${component.childProductName}`}
                  />
                </TableCell>
                <TableCell>
                  <IconActionButton
                    type="button"
                    tone="danger"
                    holdToConfirm
                    holdLabel={t("Hold to remove bundle item")}
                    onClick={() => handleRemove(component)}
                    disabled={isSaving}
                    aria-label={t("Remove bundle item")}
                  >
                    <TrashIcon />
                  </IconActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
