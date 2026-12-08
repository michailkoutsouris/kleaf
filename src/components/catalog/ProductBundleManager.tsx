import { useEffect, useMemo, useState, useId } from "react";
import { PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { EmptyState } from "@/components/ui/state";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { ProductPicker } from "@/components/ui/product-picker";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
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

interface ProductBundleManagerProps {
  product: StoreCatalogItem;
}

export default function ProductBundleManager({
  product,
}: ProductBundleManagerProps) {
  const uid = useId();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [components, setComponents] = useState<ProductBundleComponent[]>([]);
  const [catalogItems, setCatalogItems] = useState<StoreCatalogItem[]>([]);
  const [childProductId, setChildProductId] = useState("");
  const [quantityRequired, setQuantityRequired] = useState("1");
  const [notes, setNotes] = useState("");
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
  }, [product.id, toast]);

  const availableChildren = useMemo(() => {
    const existingIds = new Set(components.map((component) => component.childProductId));
    return catalogItems.filter(
      (item) => item.id !== product.id && item.itemType !== "bundle" && !existingIds.has(item.id),
    );
  }, [catalogItems, components, product.id]);

  const handleAdd = async () => {
    if (!childProductId) {
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveBundleComponent(product.id, {
        childProductId,
        quantityRequired: Number(quantityRequired || 1),
        notes: notes || undefined,
      });
      setComponents((current) =>
        current.some((component) => component.id === saved.id)
          ? current.map((component) => (component.id === saved.id ? saved : component))
          : [...current, saved],
      );
      setChildProductId("");
      setQuantityRequired("1");
      setNotes("");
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
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-[var(--control-h)] w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  return (
    // Enter adds the bundle item here; a handled Enter tells the dialog's keys to leave Save alone.
    <div
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        // The picker's search box is portaled but bubbles here through React: its Enter picks, it does not add.
        const ownField = event.currentTarget.contains(event.target as Node);
        if (ownField && childProductId && !isSaving) {
          void handleAdd();
        }
      }}
    >
      <div className="grid gap-4 grid-cols-[minmax(0,1fr)_8rem]">
        <Field>
          <FieldLabel>{t("Child catalog item")}</FieldLabel>
          <ProductPicker
            items={availableChildren.map((item) => ({
              id: item.id,
              name: item.customName,
              details: [item.categoryLabel],
            }))}
            value={childProductId || undefined}
            onChange={(id) => setChildProductId(id ?? "")}
            allowClear={false}
            placeholder={t("Select catalog item")}
            searchPlaceholder={t("Search catalog items...")}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-bundle-quantity`}>{t("Quantity required")}</FieldLabel>
          <Input
            id={`${uid}-bundle-quantity`}
            inputMode="decimal"
            value={quantityRequired}
            onChange={(e) => setQuantityRequired(e.target.value)}
          />
        </Field>
      </div>
      <div className="flex items-end gap-2">
        <Field>
          <FieldLabel htmlFor={`${uid}-bundle-notes`}>{t("Notes")}</FieldLabel>
          <Input id={`${uid}-bundle-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          onClick={handleAdd}
          loading={isSaving} loadingLabel={t("Saving…")}
          disabled={!childProductId}
        >
          <PlusIcon />
          {t("Add bundle item")}
        </Button>
      </div>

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
              <TableHead className="text-right">{t("Quantity")}</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">{t("Actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {components.map((component) => (
              <TableRow key={component.id}>
                <TableCell className="font-medium">{component.childProductName}</TableCell>
                <TableCell>{t(component.childProductType)}</TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  {component.quantityRequired}
                </TableCell>
                <TableCell>
                  <DataTableIconActionButton
                    type="button"
                    tone="danger"
                    holdToConfirm
                    holdLabel={t("Hold to remove bundle item")}
                    onClick={() => handleRemove(component)}
                    disabled={isSaving}
                    aria-label={t("Remove bundle item")}
                  >
                    <TrashIcon />
                  </DataTableIconActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
