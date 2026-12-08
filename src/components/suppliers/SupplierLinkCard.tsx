import { useId } from "react";

import { supplierOption } from "@/components/suppliers/supplier-picker";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldToggle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { StarIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { t } from "@/lib/i18n";
import type { InventorySupplier } from "@/lib/storage";

/**
 * One supplier an item or catalog entry is bought from. The inventory item's
 * links call the flag `isPreferred` and the catalog's `isPrimary`; callers map
 * it to `preferred`.
 */
export type SupplierLinkDraft = {
  supplierId: string;
  supplierSku?: string;
  costPrice?: number;
  leadTimeDays?: number;
  minimumOrderQty?: number;
  preferred?: boolean;
};

const numberOrUndefined = (value: string, parse: (text: string) => number) => (value ? parse(value) : undefined);

/**
 * THE supplier-link card: supplier, their code, cost, lead time, minimum order
 * and the preferred switch. `onChange` gets each edit; `onCommit` (when the
 * caller saves link by link) runs when a field is done with: on blur, or at
 * once for the supplier and the switch, with the patch the state has not
 * taken yet.
 */
export function SupplierLinkCard({
  index,
  link,
  suppliers,
  onChange,
  onCommit,
  onRemove,
  holdToConfirm = false,
  disabled = false,
}: {
  index: number;
  link: SupplierLinkDraft;
  suppliers: InventorySupplier[];
  onChange: (patch: Partial<SupplierLinkDraft>) => void;
  onCommit?: (patch?: Partial<SupplierLinkDraft>) => void;
  onRemove: () => void;
  holdToConfirm?: boolean;
  disabled?: boolean;
}) {
  const uid = useId();
  const { currencyCode } = useOrganizationCurrency();
  const pick = (patch: Partial<SupplierLinkDraft>) => {
    onChange(patch);
    onCommit?.(patch);
  };
  const commit = onCommit ? () => onCommit() : undefined;

  return (
    <div role="group" aria-label={`${t("Supplier")} #${index + 1}`} className="kleaf-subpanel space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-control font-medium text-foreground">
          {t("Supplier")} #{index + 1}
          {link.preferred && (
            <Badge icon={StarIcon} tone="info">
              {t("Preferred")}
            </Badge>
          )}
        </p>
        <DataTableIconActionButton
          type="button"
          tone="danger"
          holdToConfirm={holdToConfirm}
          holdLabel={t("Hold to remove supplier")}
          onClick={onRemove}
          aria-label={t("Remove supplier")}
          disabled={disabled}
        >
          <TrashIcon />
        </DataTableIconActionButton>
      </div>

      <FieldRow>
        <EntityPicker
          label={t("Supplier")}
          options={suppliers.map(supplierOption)}
          value={link.supplierId || ""}
          onChange={(supplierId) => pick({ supplierId })}
          placeholder={t("Select supplier")}
        />
        <Field>
          <FieldLabel htmlFor={`${uid}-sku`}>{t("Supplier SKU")}</FieldLabel>
          <Input
            id={`${uid}-sku`}
            value={link.supplierSku || ""}
            onChange={(event) => onChange({ supplierSku: event.target.value })}
            onBlur={commit}
            placeholder={t("Supplier's product code")}
            maxLength={100}
          />
        </Field>
      </FieldRow>

      <FieldRow columns={3}>
        <Field>
          <FieldLabel htmlFor={`${uid}-cost`}>{t("Cost Price")}</FieldLabel>
          <MoneyInput
            id={`${uid}-cost`}
            currencyCode={currencyCode}
            min="0"
            max="99999999.99"
            step="0.01"
            value={link.costPrice || ""}
            onChange={(event) => onChange({ costPrice: numberOrUndefined(event.target.value, parseFloat) })}
            onBlur={commit}
            placeholder="0.00"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-lead`}>{t("Lead Time (days)")}</FieldLabel>
          <Input
            id={`${uid}-lead`}
            type="number"
            min="0"
            max="3650"
            value={link.leadTimeDays || ""}
            onChange={(event) => onChange({ leadTimeDays: numberOrUndefined(event.target.value, (text) => parseInt(text, 10)) })}
            onBlur={commit}
            placeholder="0"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-moq`}>{t("Min Order Qty")}</FieldLabel>
          <Input
            id={`${uid}-moq`}
            type="number"
            min="1"
            max="999999"
            value={link.minimumOrderQty || ""}
            onChange={(event) => onChange({ minimumOrderQty: numberOrUndefined(event.target.value, (text) => parseInt(text, 10)) })}
            onBlur={commit}
            placeholder="1"
          />
        </Field>
      </FieldRow>

      <FieldToggle htmlFor={`${uid}-preferred`} label={t("Preferred Supplier")}>
        <Switch id={`${uid}-preferred`} checked={link.preferred || false} onCheckedChange={(preferred) => pick({ preferred })} />
      </FieldToggle>
    </div>
  );
}
