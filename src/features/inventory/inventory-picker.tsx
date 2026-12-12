// An inventory item as every line and component picks it, and the quick-add
// that creates one beside the dialog (purchase orders, repair orders, catalog
// components).
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { formatMoney } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import { formatUnitLabel } from "@/lib/unit-options";
import InventoryItemDialog from "./InventoryItemDialog";
import type { InventoryItem } from "./inventory-storage";
import { addWording } from "@/lib/record-wording";

type InventoryRow = Pick<InventoryItem, "id" | "name" | "sku" | "unit" | "currentStock" | "status">;

/**
 * An inventory item in the ProductPicker: its SKU, unit, stock and `price`
 * (what the line pays: the cost on a purchase, the selling price on a repair).
 * An inactive item, like an inactive catalog item, is offered to no new line
 * and stays only on the lines that already hold it.
 */
export const inventoryPickerItem = (item: InventoryRow, price: number | null | undefined, currency: string | null | undefined) => ({
  id: item.id,
  name: item.name,
  code: item.sku,
  details: [
    formatUnitLabel(item.unit),
    typeof item.currentStock === "number" && labelValue(t("Stock"), item.currentStock),
    typeof price === "number" && formatMoney(price, currency),
  ],
  inactive: item.status === "inactive",
});

/** The "Add item" sidecar, handing the saved item to `onSaved`. */
export function inventoryItemQuickAdd(onSaved?: (created?: InventoryItem) => void): SidecarAction {
  return {
    id: "inventory-item",
    label: addWording("inventory_item"),
    icon: MODULES.inventory.icon,
    render: ({ close }) => <InventoryItemDialog open onClose={close} onSaved={onSaved} />,
  };
}
