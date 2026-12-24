// A catalog entry as every product line picks it: the lines of sales, quotes,
// repair orders, price lists and the bundle manager all use these.
import { formatMoney } from "@/lib/formats";
import type { StoreCatalogItem } from "./catalog-storage";

type CatalogRow = Pick<StoreCatalogItem, "id" | "customName" | "categoryLabel" | "defaultPrice" | "isActive" | "barcode">;

/** Whether a new line has anything to pick: inactive items only stay on lines that already hold them. */
export const hasPickableCatalogItems = (items: readonly Pick<CatalogRow, "isActive">[]) =>
  items.some((item) => item.isActive !== false);

/** A catalog entry in the ProductPicker: its category and price under the name; an inactive one only as a line's current item. */
export const catalogPickerItem = (item: CatalogRow, currency: string | null | undefined) => ({
  id: item.id,
  name: item.customName || item.id,
  barcode: item.barcode,
  details: [item.categoryLabel, typeof item.defaultPrice === "number" && formatMoney(item.defaultPrice, currency)],
  inactive: item.isActive === false,
});
