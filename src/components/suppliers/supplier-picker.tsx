import { useMemo } from "react";

import SupplierDialog from "@/components/suppliers/SupplierDialog";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { InventorySupplier } from "@/lib/storage";

/** What the picker needs of a supplier; a bill's and an order's supplier rows both have it. */
export interface SupplierLike {
  id: string | number;
  name: string;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
}

/** A supplier as a picker option; a list of supplier links (one picker per row) uses it directly. */
export const supplierOption = (supplier: SupplierLike) => ({
  value: String(supplier.id),
  label: supplier.name,
  description: supplier.taxId || undefined,
  keywords: [supplier.taxId, supplier.email, supplier.phone].filter((entry): entry is string => Boolean(entry)),
});

interface SupplierPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: SupplierLike) => void;
  /** The suppliers to list; left out, the picker reads them itself. */
  records?: SupplierLike[];
}

/** THE supplier picker: every dialog that picks a supplier lists, searches and quick-adds them alike. */
export function useSupplierPicker({ value, onChange, records }: SupplierPickerArgs): DomainPicker<SupplierLike> {
  const { data } = useRpcQuery<InventorySupplier[]>(api.inventory.listInventorySuppliers, {}, { enabled: records === undefined });
  const [all, add] = useAddedRecords<SupplierLike>(records ?? data, (supplier) => String(supplier.id));
  const options = useMemo(() => all.map(supplierOption), [all]);
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((supplier) => String(supplier.id) === id)),
      placeholder: t("Select supplier"),
      searchPlaceholder: t("Search..."),
      emptyLabel: t("No matches"),
    },
    quickAdd: supplierQuickAdd((created) => {
      add(created);
      onChange(String(created.id), created);
    }),
  };
}

/** The sidecar's "New supplier" action, for a host that is not one picker (a list of supplier links). */
export function supplierQuickAdd(onSaved: (created: InventorySupplier) => void): SidecarAction {
  return {
    id: "supplier",
    label: t("New supplier"),
    icon: OPERATION_MODULE_ICONS["suppliers-orders"],
    render: ({ close }) => <SupplierDialog open onClose={close} onSaved={(created) => created && onSaved(created)} />,
  };
}
