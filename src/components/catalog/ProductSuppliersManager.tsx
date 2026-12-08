import { useEffect, useState } from "react";
import { PlusIcon } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { SupplierLinkCard, type SupplierLinkDraft } from "@/components/suppliers/SupplierLinkCard";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { useToast } from "@/hooks/use-toast";
import { retryAction } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { chooseOnly } from "@/lib/single-choice";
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

  if (isLoading) {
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
