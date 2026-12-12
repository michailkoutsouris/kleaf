import { useMemo } from "react";

import CategoryDialog from "./CategoryDialog";
import { compareCategories } from "./inventory-ui";
import type { InventoryCategory } from "./inventory-storage";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** THE inventory category picker: the categories in their order, "No category" to clear, and a New category quick-add. */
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
      placeholder: t("No category"),
      searchPlaceholder: t("Search"),
      emptyLabel: records.length ? t("No matches") : t("No categories yet"),
    },
    quickAdd: {
      id: "category",
      label: t("New category"),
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
