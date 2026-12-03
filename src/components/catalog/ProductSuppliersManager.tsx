import { useEffect, useState } from "react";
import { Plus, Star, Trash2 } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { Field, FieldLabel, FieldToggle } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { retryAction } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  getInventorySuppliers,
  getProductSuppliers,
  removeProductSupplier,
  saveProductSupplier,
  type InventorySupplier,
  type ProductSupplierLink,
  type StoreCatalogItem,
} from "@/lib/storage";

interface ProductSuppliersManagerProps {
  product: StoreCatalogItem;
}

interface EditableProductSupplierLink extends ProductSupplierLink {
  localId: string;
}

const createTemporaryLocalId = () =>
  `tmp-product-supplier-link-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const toEditableLink = (
  product: StoreCatalogItem,
  link?: ProductSupplierLink,
): EditableProductSupplierLink => ({
  localId: link?.id ?? createTemporaryLocalId(),
  id: link?.id ?? "",
  productId: product.id,
  productName: product.customName,
  itemType: product.itemType,
  supplierId: link?.supplierId ?? "",
  supplierName: link?.supplierName ?? "",
  supplierSku: link?.supplierSku,
  costPrice: link?.costPrice,
  leadTimeDays: link?.leadTimeDays,
  minimumOrderQty: link?.minimumOrderQty,
  isPrimary: link?.isPrimary,
  notes: link?.notes,
});

const isPersistedLink = (link: EditableProductSupplierLink) =>
  Boolean(link.id) && !link.id.startsWith("tmp-");

export default function ProductSuppliersManager({
  product,
}: ProductSuppliersManagerProps) {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [links, setLinks] = useState<EditableProductSupplierLink[]>([]);
  const [suppliers, setSuppliers] = useState<InventorySupplier[]>([]);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      setIsLoading(true);
      try {
        const [supplierRows, linkRows] = await Promise.all([
          getInventorySuppliers({ status: "active" }),
          getProductSuppliers(product.id),
        ]);

        if (!cancelled) {
          setSuppliers(supplierRows);
          setLinks(linkRows.map((link) => toEditableLink(product, link)));
        }
      } catch (error) {
        if (!cancelled) {
          toast({
            title: t("Couldn't load data"),
            description: t("Failed to load supplier links."),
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
  }, [product, toast]);

  const updateLink = (
    localId: string,
    patch: Partial<EditableProductSupplierLink>,
  ) => {
    setLinks((current) =>
      current.map((link) =>
        link.localId === localId
          ? {
              ...link,
              ...patch,
            }
          : patch.isPrimary
            ? { ...link, isPrimary: false }
            : link,
      ),
    );
  };

  const persistLink = async (
    localId: string,
    draftLink?: EditableProductSupplierLink,
  ) => {
    const link =
      draftLink ??
      links.find((currentLink) => currentLink.localId === localId);
    if (!link || !link.supplierId) {
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveProductSupplier(product.id, {
        id: isPersistedLink(link) ? link.id : undefined,
        supplierId: link.supplierId,
        supplierSku: link.supplierSku || undefined,
        costPrice: link.costPrice,
        leadTimeDays: link.leadTimeDays,
        minimumOrderQty: link.minimumOrderQty,
        isPrimary: link.isPrimary,
        notes: link.notes || undefined,
      });

      setLinks((current) =>
        current.map((currentLink) =>
          currentLink.localId === localId
            ? {
                ...toEditableLink(product, saved),
                localId: saved.id,
              }
            : saved.isPrimary
              ? { ...currentLink, isPrimary: false }
              : currentLink,
        ),
      );
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to link supplier."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddSupplier = () => {
    setLinks((current) => [...current, toEditableLink(product)]);
  };

  const handleRemoveSupplier = async (localId: string) => {
    const link = links.find((currentLink) => currentLink.localId === localId);
    if (!link) {
      return;
    }

    if (!isPersistedLink(link)) {
      setLinks((current) =>
        current.filter((currentLink) => currentLink.localId !== localId),
      );
      return;
    }

    setIsSaving(true);
    try {
      await removeProductSupplier(product.id, link.id);
      setLinks((current) =>
        current.filter((currentLink) => currentLink.localId !== localId),
      );
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to remove supplier link."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-[var(--control-h)] w-40" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  return (
    // A link saves as its fields change: Enter saves the field it is in and
    // must not reach the dialog's Save.
    <div
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.stopPropagation();
        if (event.target instanceof HTMLInputElement) event.target.blur();
      }}
    >
      <EditableCollectionSection
        action={
          <Button
            type="button"
            variant="outline"
            onClick={handleAddSupplier}
            disabled={suppliers.length === 0 || isSaving}
          >
            <Plus />
            {t("Add Supplier")}
          </Button>
        }
        headerClassName="justify-end"
        isEmpty={links.length === 0}
        emptyState={
          suppliers.length === 0 ? (
            <EmptyState
              density="compact"
              title={t("No suppliers available. Add suppliers first.")}
            />
          ) : (
            <EmptyState
              density="compact"
              title={t("No suppliers linked yet")}
              description={t("Click 'Add Supplier' to link suppliers to this item")}
            />
          )
        }
        bodyClassName="space-y-3"
      >
        {links.map((link, index) => (
          <div
            key={link.localId}
            role="group"
            aria-label={`${t("Supplier")} #${index + 1}`}
            className="space-y-3 rounded-md border border-border p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-[0.8125rem] font-medium text-foreground">
                {t("Supplier")} #{index + 1}
                {link.isPrimary && (
                  <Badge icon={Star} variant="default">
                    {t("Preferred")}
                  </Badge>
                )}
              </p>
              <DataTableIconActionButton
                type="button"
                tone="danger"
                holdToConfirm={isPersistedLink(link)}
                holdLabel={t("Hold to remove supplier")}
                onClick={() => void handleRemoveSupplier(link.localId)}
                aria-label={t("Remove supplier")}
                disabled={isSaving}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Supplier")}</FieldLabel>
                <Select
                  value={link.supplierId || ""}
                  onValueChange={(value) => {
                    const supplier = suppliers.find((row) => row.id === value);
                    const nextLink = {
                      ...link,
                      supplierId: value,
                      supplierName: supplier?.name ?? "",
                    };
                    updateLink(link.localId, nextLink);
                    void persistLink(link.localId, nextLink);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select supplier")} />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor={`supplier-sku-${link.localId}`}>{t("Supplier SKU")}</FieldLabel>
                <Input
                  id={`supplier-sku-${link.localId}`}
                  value={link.supplierSku || ""}
                  onChange={(event) =>
                    updateLink(link.localId, {
                      supplierSku: event.target.value,
                    })
                  }
                  onBlur={() => void persistLink(link.localId)}
                  placeholder={t("Supplier's product code")}
                  maxLength={100}
                />
              </Field>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor={`supplier-cost-${link.localId}`}>{t("Cost Price")}</FieldLabel>
                <MoneyInput
                  id={`supplier-cost-${link.localId}`}
                  currencyCode={organizationCurrency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={link.costPrice || ""}
                  onChange={(event) =>
                    updateLink(link.localId, {
                      costPrice: event.target.value
                        ? parseFloat(event.target.value)
                        : undefined,
                    })
                  }
                  onBlur={() => void persistLink(link.localId)}
                  placeholder="0.00"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor={`supplier-lead-${link.localId}`}>{t("Lead Time (days)")}</FieldLabel>
                <Input
                  id={`supplier-lead-${link.localId}`}
                  type="number"
                  min="0"
                  max="3650"
                  value={link.leadTimeDays || ""}
                  onChange={(event) =>
                    updateLink(link.localId, {
                      leadTimeDays: event.target.value
                        ? parseInt(event.target.value, 10)
                        : undefined,
                    })
                  }
                  onBlur={() => void persistLink(link.localId)}
                  placeholder="0"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor={`supplier-moq-${link.localId}`}>{t("Min Order Qty")}</FieldLabel>
                <Input
                  id={`supplier-moq-${link.localId}`}
                  type="number"
                  min="1"
                  max="999999"
                  value={link.minimumOrderQty || ""}
                  onChange={(event) =>
                    updateLink(link.localId, {
                      minimumOrderQty: event.target.value
                        ? parseInt(event.target.value, 10)
                        : undefined,
                    })
                  }
                  onBlur={() => void persistLink(link.localId)}
                  placeholder="1"
                />
              </Field>
            </div>

            <FieldToggle
              htmlFor={`preferred-product-supplier-${link.localId}`}
              label={t("Preferred Supplier")}
            >
              <Switch
                id={`preferred-product-supplier-${link.localId}`}
                checked={link.isPrimary || false}
                onCheckedChange={(checked) => {
                  const nextLink = {
                    ...link,
                    isPrimary: checked,
                  };
                  updateLink(link.localId, nextLink);
                  void persistLink(link.localId, nextLink);
                }}
              />
            </FieldToggle>
          </div>
        ))}
      </EditableCollectionSection>
    </div>
  );
}
