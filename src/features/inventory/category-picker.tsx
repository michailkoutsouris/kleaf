import { useMemo } from "react";

import CategoryDialog from "./CategoryDialog";
import { compareCategories } from "./inventory-ui";
import type { InventoryCategory } from "./inventory-storage";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { MODULES } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { addWording, pickerWording } from "@/lib/record-wording";

/** THE inventory category picker: the categories in their order, "No category" to clear, and an Add category quick-add. */
export function useCategoryPicker({ value, onChange, enabled = true }: { value: string; onChange: (id: string) => void; enabled?: boolean }): DomainPicker<InventoryCategory> {
  const { data } = useRpcQuery(api.inventory.listInventoryCategories, {}, { enabled });
  const sorted = useMemo(() => (data ? [...data].sort(compareCategories) : undefined), [data]);
  const [records, add] = useAddedRecords(sorted, (category) => category.id);
  const options = useMemo(() => records.map((category) => ({ value: category.id, label: category.name })), [records]);
  return {
    records,
    picker: {
      options,
      value,
      onChange,
      ...pickerWording("inventory_category", records.length > 0),
    },
    quickAdd: {
      id: "category",
      label: addWording("inventory_category"),
      icon: MODULES.inventory.icon,
      render: ({ close }) => (
        <CategoryDialog
          open
          sortOrder={records.length}
          onClose={close}
          onSaved={(created) => {
            if (!created) return;
            add(created);
            onChange(created.id);
          }}
        />
      ),
    },
  };
}
