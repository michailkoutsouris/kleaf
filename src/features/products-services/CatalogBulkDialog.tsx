import { useId, useState } from "react";

import { BulkChangeDialog, BulkStatusField, type BulkDialogProps } from "@/components/BulkChangeDialog";
import { FieldRow } from "@/components/ui/field";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { t } from "@/lib/i18n";
import { FIELD_LABELS } from "@/shared/field-labels";
import { isActiveStatus, type ActiveStatus } from "@/shared/vocabularies";
import { updateCatalogItems, type StoreCatalogItem } from "./catalog-storage";

/** A price, tax group or status for the ticked catalog items. Their category is their template's, so it is not among them. */
export function CatalogBulkDialog(props: BulkDialogProps<StoreCatalogItem>) {
  const uid = useId();
  const [taxGroupId, setTaxGroupId] = useState("");
  const [status, setStatus] = useState<ActiveStatus | "">("");
  return (
    <BulkChangeDialog
      {...props}
      name={(item) => item.customName}
      prices={[{ value: "defaultPrice", label: t(FIELD_LABELS.sellingPrice) }]}
      set={{ taxGroupId: taxGroupId || undefined, isActive: status ? isActiveStatus(status) : undefined }}
      save={updateCatalogItems}
    >
      <FieldRow>
        <TaxGroupPicker id={`${uid}-tax-group`} label={t("Tax group")} value={taxGroupId} onChange={setTaxGroupId} inheritLabel={t("Leave as it is")} />
        <BulkStatusField value={status} onChange={setStatus} />
      </FieldRow>
    </BulkChangeDialog>
  );
}
