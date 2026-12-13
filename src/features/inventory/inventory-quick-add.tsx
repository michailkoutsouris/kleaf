// The quick-add sidecar that creates an inventory item beside a document or catalog dialog.
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { MODULES } from "@/lib/modules";
import { addWording } from "@/lib/record-wording";
import InventoryItemDialog from "./InventoryItemDialog";
import type { InventoryItem } from "./inventory-storage";

/** The "Add item" sidecar, handing the saved item to `onSaved`. */
export function inventoryItemQuickAdd(onSaved?: (created?: InventoryItem) => void): SidecarAction {
  return {
    id: "inventory-item",
    label: addWording("inventory_item"),
    icon: MODULES.inventory.icon,
    render: ({ close }) => <InventoryItemDialog open onClose={close} onSaved={onSaved} />,
  };
}
