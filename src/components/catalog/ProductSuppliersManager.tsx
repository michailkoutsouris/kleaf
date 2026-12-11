import { useMemo, useState } from "react";
import { useFormFill } from "@/components/ui/field";
import { PlusIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { SupplierLinkCard, type SupplierLinkDraft } from "@/components/suppliers/SupplierLinkCard";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { toast } from "@/lib/toast";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import { chooseOnly } from "@/lib/single-choice";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { removeProductSupplier, saveProductSupplier, type ProductSupplierLink, type StoreCatalogItem } from "@/lib/catalog-storage";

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
  Boolean(link.id);

export default function ProductSuppliersManager({
  product,
}: ProductSuppliersManagerProps) {
  const [isSaving, setIsSaving] = useState(false);
  const suppliersQuery = useRpcQuery<InventorySupplier[]>(api.inventory.listInventorySuppliers, { status: "active" });
  const linksQuery = useRpcQuery<ProductSupplierLink[]>(api.productSuppliers.listProductSuppliers, { productId: product.id });
  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data]);
  // The saved links, edited in place; a link not saved yet stays when the list refreshes.
  const [links, setLinks] = useState<EditableProductSupplierLink[]>([]);
  useFormFill(true, [linksQuery.data], () =>
    setLinks((current) => [
      ...(linksQuery.data ?? []).map((link) => toEditableLink(product, link)),
      ...current.filter((link) => !isPersistedLink(link)),
    ]),
  );

  const updateLink = (localId: string, patch: Partial<EditableProductSupplierLink>) => {
    setLinks((current) => {
      const index = current.findIndex((link) => link.localId === localId);
      const next = current.map((link, i) => (i === index ? { ...link, ...patch } : link));
      return patch.isPrimary ? chooseOnly(next, index, "isPrimary") : next;
    });
  };

  /** The card's fields as this link's: the flag is `isPrimary` here, and the supplier brings its name. */
  const fromDraft = ({ preferred, ...patch }: Partial<SupplierLinkDraft>): Partial<EditableProductSupplierLink> => ({
    ...patch,
    ...(preferred === undefined ? {} : { isPrimary: preferred }),
    ...(patch.supplierId === undefined ? {} : { supplierName: suppliers.find((row) => row.id === patch.supplierId)?.name ?? "" }),
  });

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

  if ((suppliersQuery.isError && !suppliersQuery.data) || (linksQuery.isError && !linksQuery.data)) {
    return (
      <ErrorState
        onRetry={() => {
          void suppliersQuery.refetch();
          void linksQuery.refetch();
        }}
      />
    );
  }
  if (suppliersQuery.isPending || linksQuery.isPending) {
    return (
      <LinesSkeleton controls count={2} />
    );
  }

  return (
    // A link saves as its fields change: Enter saves the field it is in, and
    // a handled Enter tells the dialog's keys to leave Save alone.
    <div
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        event.target.blur();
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
            <PlusIcon />
            {t("Add Supplier")}
          </Button>
        }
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
      >
        {links.map((link, index) => (
          <SupplierLinkCard
            key={link.localId}
            index={index}
            link={{ ...link, preferred: link.isPrimary }}
            suppliers={suppliers}
            onChange={(patch) => updateLink(link.localId, fromDraft(patch))}
            onCommit={(patch) => void persistLink(link.localId, patch ? { ...link, ...fromDraft(patch) } : undefined)}
            onRemove={() => void handleRemoveSupplier(link.localId)}
            holdToConfirm={isPersistedLink(link)}
            disabled={isSaving}
          />
        ))}
      </EditableCollectionSection>
    </div>
  );
}
