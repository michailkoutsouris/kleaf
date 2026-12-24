import { useMemo } from "react";

import SupplierDialog from "./SupplierDialog";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { MODULES } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { InventorySupplier } from "./suppliers-storage";
import { addWording, pickerWording } from "@/lib/record-wording";
import { SEARCH_FIELDS } from "@/shared/search";
import type { SupplierPaymentTerms } from "@/shared/vocabularies";

/** What the picker needs of a supplier; a bill's and an order's supplier rows both have it. */
export interface SupplierLike {
  id: string;
  name: string;
  legalName?: string | null;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
  paymentTerms?: SupplierPaymentTerms | null;
}

/** A supplier as a picker option; a list of supplier links (one picker per row) uses it directly. */
export const supplierOption = (supplier: SupplierLike) => ({
  value: supplier.id,
  label: supplier.name,
  description: supplier.taxId || undefined,
  keywords: SEARCH_FIELDS.supplier(supplier).filter((entry): entry is string => Boolean(entry)),
});

interface SupplierPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: SupplierLike) => void;
}

/** THE supplier picker: every dialog that picks a supplier lists, searches and quick-adds them alike. */
export function useSupplierPicker({ value, onChange }: SupplierPickerArgs): DomainPicker<SupplierLike> {
  const { data } = useRpcQuery(api.suppliers.listSuppliers, {});
  const [all, add] = useAddedRecords<SupplierLike>(data, (supplier) => supplier.id);
  const options = useMemo(() => all.map(supplierOption), [all]);
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((supplier) => supplier.id === id)),
      ...pickerWording("inventory_supplier", all.length > 0),
    },
    quickAdd: supplierQuickAdd((created) => {
      add(created);
      onChange(created.id, created);
    }),
  };
}

/** The sidecar's add-supplier action, for a host that is not one picker (a list of supplier links). */
export function supplierQuickAdd(onSaved?: (created: InventorySupplier) => void): SidecarAction {
  return {
    id: "supplier",
    label: addWording("inventory_supplier"),
    icon: MODULES["suppliers-orders"].icon,
    render: ({ close }) => <SupplierDialog open onClose={close} onSaved={(created) => created && onSaved?.(created)} />,
  };
}
