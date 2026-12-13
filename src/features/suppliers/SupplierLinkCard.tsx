import { useId, useMemo, useState, type Dispatch, type SetStateAction } from "react";

import { supplierOption, supplierQuickAdd } from "./supplier-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { EmptyState } from "@/components/ui/state";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldToggle } from "@/components/ui/field";
import { Input, NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PlusIcon, StarIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { numberOrUndefined } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { chooseOnly, removeKeepingChoice } from "@/lib/single-choice";
import { SUPPLIER_LINK_MAX } from "@/shared/field-limits";
import type { InventorySupplier } from "./suppliers-storage";
import { RECORD_WORDING, pickerWording } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

/** One supplier an inventory item or a catalog entry is bought from, as both save it (supplierLinkFields). */
export type SupplierLinkDraft = {
  supplierId: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  isPrimary?: boolean;
};

// Lead time and minimum order are whole numbers.
const wholeOrUndefined = (value: string) => {
  const parsed = numberOrUndefined(value);
  return parsed === undefined ? undefined : Math.trunc(parsed);
};

/** A link as the form holds it: `key` stays with the link while others are added or removed. */
export type SupplierLinkRow = SupplierLinkDraft & { key: string };

/** The saved links as form rows. */
export const supplierLinkRows = (links: readonly SupplierLinkDraft[]): SupplierLinkRow[] =>
  links.map((link) => ({ ...link, key: crypto.randomUUID() }));

/** A new link (to `supplierId`, or still to pick); the first one is preferred. */
const newSupplierLink = (rows: readonly SupplierLinkRow[], supplierId = ""): SupplierLinkRow => ({
  key: crypto.randomUUID(),
  supplierId,
  isPrimary: rows.length === 0,
});

/** The links an item's save sends: the ones naming a supplier, their code trimmed. */
export const linksToSave = (rows: readonly SupplierLinkRow[]): SupplierLinkDraft[] =>
  rows
    .filter((row) => Boolean(row.supplierId))
    .map((row) => ({
      supplierId: row.supplierId,
      supplierSku: row.supplierSku?.trim() || undefined,
      costPrice: row.costPrice,
      leadTimeDays: row.leadTimeDays,
      minimumOrderQty: row.minimumOrderQty,
      isPrimary: row.isPrimary,
    }));

/**
 * The suppliers a link may name (`provided`, else the active ones), with one
 * made in the sidecar shown before the list refreshes, and that sidecar
 * action, which also links the new supplier.
 */
export function useSupplierLinkChoices(
  enabled: boolean,
  setLinks: Dispatch<SetStateAction<SupplierLinkRow[]>>,
  provided?: InventorySupplier[],
) {
  const { data } = useRpcQuery(api.suppliers.listSuppliers, { status: "active" }, { enabled: enabled && !provided });
  const [made, setMade] = useState<InventorySupplier[]>([]);
  const suppliers = useMemo(() => {
    const listed = provided ?? data ?? [];
    return [...listed, ...made.filter((extra) => !listed.some((supplier) => supplier.id === extra.id))];
  }, [provided, data, made]);
  const quickAdd = supplierQuickAdd((created) => {
    setMade((prev) => (prev.some((supplier) => supplier.id === created.id) ? prev : [...prev, created]));
    setLinks((prev) => (prev.some((link) => link.supplierId === created.id) ? prev : [...prev, newSupplierLink(prev, created.id)]));
  });
  return { suppliers, quickAdd };
}

/**
 * THE supplier links of an item, inventory or catalog: edited in the form and
 * saved with the item, so Cancel discards them. One preferred supplier.
 */
export function SupplierLinksEditor({
  links,
  onChange,
  suppliers,
}: {
  links: SupplierLinkRow[];
  onChange: (links: SupplierLinkRow[]) => void;
  suppliers: InventorySupplier[];
}) {
  return (
    <EditableCollectionSection
      action={
        <Button type="button" variant="outline" onClick={() => onChange([...links, newSupplierLink(links)])} disabled={suppliers.length === 0}>
          <PlusIcon />
          {t(RECORD_WORDING.inventory_supplier.add)}
        </Button>
      }
      isEmpty={links.length === 0}
      emptyState={
        suppliers.length === 0 ? (
          <EmptyState density="compact" title={t("No suppliers available. Add suppliers first.")} />
        ) : (
          <EmptyState
            density="compact"
            title={t("No suppliers linked yet")}
            description={t("Click 'Add supplier' to link suppliers to this item")}
          />
        )
      }
    >
      {links.map((link, index) => (
        <SupplierLinkCard
          key={link.key}
          index={index}
          link={link}
          suppliers={suppliers}
          onChange={(patch) => {
            const next = links.map((row, i) => (i === index ? { ...row, ...patch } : row));
            onChange(patch.isPrimary ? chooseOnly(next, index, "isPrimary") : next);
          }}
          onRemove={() => onChange(removeKeepingChoice(links, index, "isPrimary"))}
        />
      ))}
    </EditableCollectionSection>
  );
}

/** One supplier link: supplier, their code, cost, lead time, minimum order and the preferred switch. */
function SupplierLinkCard({
  index,
  link,
  suppliers,
  onChange,
  onRemove,
}: {
  index: number;
  link: SupplierLinkDraft;
  suppliers: InventorySupplier[];
  onChange: (patch: Partial<SupplierLinkDraft>) => void;
  onRemove: () => void;
}) {
  const uid = useId();

  return (
    <div role="group" aria-label={t("Supplier {{number}}", { number: index + 1 })} className="kleaf-subpanel space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-control font-medium text-foreground">
          {t("Supplier")} #{index + 1}
          {link.isPrimary && (
            <Badge icon={StarIcon} tone="info">
              {t("Preferred")}
            </Badge>
          )}
        </p>
        <IconActionButton
          type="button"
          tone="danger"
          onClick={onRemove}
          aria-label={t("Remove supplier")}
        >
          <TrashIcon />
        </IconActionButton>
      </div>

      <FieldRow>
        <EntityPicker
          label={t("Supplier")}
          options={suppliers.map(supplierOption)}
          value={link.supplierId || ""}
          onChange={(supplierId) => onChange({ supplierId })}
          {...pickerWording("inventory_supplier", suppliers.length > 0)}
        />
        <Field>
          <FieldLabel htmlFor={`${uid}-sku`}>{t("Supplier SKU")}</FieldLabel>
          <Input
            id={`${uid}-sku`}
            value={link.supplierSku || ""}
            onChange={(event) => onChange({ supplierSku: event.target.value })}
            placeholder={t("Supplier's product code")}
            maxLength={SUPPLIER_LINK_MAX.supplierSku}
          />
        </Field>
      </FieldRow>

      <FieldRow columns={3}>
        <Field>
          <FieldLabel htmlFor={`${uid}-cost`}>{t(FIELD_LABELS.unitCost)}</FieldLabel>
          <MoneyInput
            id={`${uid}-cost`}
            value={link.costPrice || ""}
            onChange={(event) => onChange({ costPrice: numberOrUndefined(event.target.value) })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-lead`}>{t("Lead time (days)")}</FieldLabel>
          <NumberInput
            id={`${uid}-lead`}
            min="0"
            max="3650"
            value={link.leadTimeDays || ""}
            onChange={(event) => onChange({ leadTimeDays: wholeOrUndefined(event.target.value) })}
            placeholder="0"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-moq`}>{t("Min order qty")}</FieldLabel>
          <NumberInput
            id={`${uid}-moq`}
            min="1"
            max="999999"
            value={link.minimumOrderQty || ""}
            onChange={(event) => onChange({ minimumOrderQty: wholeOrUndefined(event.target.value) })}
            placeholder="1"
          />
        </Field>
      </FieldRow>

      <FieldToggle htmlFor={`${uid}-preferred`} label={t("Preferred supplier")}>
        <Switch id={`${uid}-preferred`} checked={link.isPrimary || false} onCheckedChange={(isPrimary) => onChange({ isPrimary })} />
      </FieldToggle>
    </div>
  );
}
