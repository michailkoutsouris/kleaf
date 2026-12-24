import { useId, useState } from "react";

import { BulkChangeDialog, BulkStatusField, type BulkDialogProps } from "@/components/BulkChangeDialog";
import { EntityPicker } from "@/components/ui/entity-picker";
import { FieldRow } from "@/components/ui/field";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useSupplierPicker } from "@/features/suppliers/supplier-picker";
import { t } from "@/lib/i18n";
import { FIELD_LABELS } from "@/shared/field-labels";
import type { ActiveStatus } from "@/shared/vocabularies";
import { useCategoryPicker } from "./category-picker";
import { updateInventoryItems, type InventoryItem } from "./inventory-storage";

/** A price, category, preferred supplier, tax group or status for the ticked inventory items. */
export function InventoryBulkDialog(props: BulkDialogProps<InventoryItem>) {
  const uid = useId();
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [taxGroupId, setTaxGroupId] = useState("");
  const [status, setStatus] = useState<ActiveStatus | "">("");
  const category = useCategoryPicker({ value: categoryId, onChange: setCategoryId });
  const supplier = useSupplierPicker({ value: supplierId, onChange: setSupplierId });
  const leave = { clearable: true, noneLabel: t("Leave as it is"), placeholder: t("Leave as it is") };
  return (
    <BulkChangeDialog
      {...props}
      name={(item) => item.name}
      prices={[
        { value: "sellingPrice", label: t(FIELD_LABELS.sellingPrice) },
        { value: "costPrice", label: t(FIELD_LABELS.unitCost) },
        { value: "wholesalePrice", label: t("Wholesale price") },
      ]}
      priceHint={t("A product sold from one of these items keeps its own price.")}
      set={{
        categoryId: categoryId || undefined,
        primarySupplierId: supplierId || undefined,
        taxGroupId: taxGroupId || undefined,
        status: status || undefined,
      }}
      quickAdd={[category.quickAdd, supplier.quickAdd]}
      save={updateInventoryItems}
    >
      <FieldRow>
        <EntityPicker id={`${uid}-category`} label={t("Category")} {...category.picker} {...leave} />
        <EntityPicker id={`${uid}-supplier`} label={t("Preferred supplier")} {...supplier.picker} {...leave} />
      </FieldRow>
      <FieldRow>
        <TaxGroupPicker id={`${uid}-tax-group`} label={t("Tax group")} value={taxGroupId} onChange={setTaxGroupId} inheritLabel={leave.noneLabel} />
        <BulkStatusField value={status} onChange={setStatus} />
      </FieldRow>
    </BulkChangeDialog>
  );
}
