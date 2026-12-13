// The quick-add sidecar that creates a catalog item beside a document dialog.
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { MODULES } from "@/lib/modules";
import { addWording } from "@/lib/record-wording";
import CatalogItemDialog from "./CatalogItemDialog";
import type { StoreCatalogItem } from "./catalog-storage";

/** The "Add catalog item" sidecar: an item typed in by hand, handed to `onSaved` once saved. */
export function catalogQuickAdd(onSaved?: (created: StoreCatalogItem) => void): SidecarAction {
  return {
    id: "catalog",
    label: addWording("product_service"),
    icon: MODULES["products-services"].icon,
    render: ({ close }) => <CatalogItemDialog open onClose={close} onSaved={onSaved} />,
  };
}
