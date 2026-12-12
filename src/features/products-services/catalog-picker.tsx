// A catalog entry as every product line picks it, and the quick-add that
// creates one beside the dialog: the lines of sales, quotes, repair orders and
// price lists, and the bundle manager, all use these.
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import CatalogItemDialog from "./CatalogItemDialog";
import type { StoreCatalogItem } from "./catalog-storage";

type CatalogRow = Pick<StoreCatalogItem, "id" | "customName" | "categoryLabel" | "defaultPrice" | "isActive">;

/** Whether a new line has anything to pick: inactive items only stay on lines that already hold them. */
export const hasPickableCatalogItems = (items: readonly Pick<CatalogRow, "isActive">[]) =>
  items.some((item) => item.isActive !== false);

/** A catalog entry in the ProductPicker: its category and price under the name; an inactive one only as a line's current item. */
export const catalogPickerItem = (item: CatalogRow, currency: string | null | undefined) => ({
  id: item.id,
  name: item.customName || item.id,
  details: [item.categoryLabel, typeof item.defaultPrice === "number" && formatMoney(item.defaultPrice, currency)],
  inactive: item.isActive === false,
});

/** The "New product / service" sidecar: an item typed in by hand, handed to `onSaved` once saved. */
export function catalogQuickAdd(onSaved?: (created: StoreCatalogItem) => void): SidecarAction {
  return {
    id: "catalog",
    label: t("New product / service"),
    icon: MODULES["products-services"].icon,
    render: ({ close }) => <CatalogItemDialog open onClose={close} onSaved={onSaved} />,
  };
}
