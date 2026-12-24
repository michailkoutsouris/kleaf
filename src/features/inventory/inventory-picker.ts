// An inventory item as every line and component picks it (purchase orders,
// repair orders, catalog components).
import { formatMoney, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import type { InventoryItem } from "./inventory-storage";

type InventoryRow = Pick<InventoryItem, "id" | "name" | "sku" | "barcode" | "unit" | "currentStock" | "status">;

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
  barcode: item.barcode,
  details: [
    formatUnitLabel(item.unit),
    typeof item.currentStock === "number" && labelValue(t("Stock"), formatNumber(item.currentStock)),
    typeof price === "number" && formatMoney(price, currency),
  ],
  inactive: item.status === "inactive",
});
