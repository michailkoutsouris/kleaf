
import { EntityPicker, type EntityPickerProps } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { useDisplayMemo } from "@/lib/formats";

/** A product, service or inventory item as the product picker lists it. */
interface ProductPickerItem {
  id: string;
  name: string;
  /** SKU or code: first under the name, and searched like the name. */
  code?: string | null;
  /** Searched but not shown, so a scan into the search finds it. */
  barcode?: string | null;
  /** More facts under the name (unit, stock, price), in this order; empty ones are skipped. */
  details?: Array<string | null | undefined | false>;
  /** An inactive item: never offered for a new pick, but still shown (marked) where it is already picked. */
  inactive?: boolean;
}

type ProductPickerProps = Omit<EntityPickerProps, "options" | "searchPlaceholder" | "emptyLabel"> & { items: ProductPickerItem[] };

/**
 * THE product selector: every place that picks a product, a service or an inventory item (a
 * line, a component, a bundle item, a price tier) uses it, so all of them search and read alike.
 * To add on pick, pass no `value` and act in `onChange`. An inactive item is
 * listed only as the current value, so a line keeps its item and no new line picks it.
 */
export function ProductPicker({ items, placeholder, ...props }: ProductPickerProps) {
  const { value } = props;
  const options = useDisplayMemo(
    () =>
      items.filter((item) => !item.inactive || item.id === value).map((item) => ({
        value: item.id,
        label: item.name,
        description: [item.code, ...(item.details ?? []), item.inactive && t("Inactive")].filter(Boolean).join(" · ") || undefined,
        // A search is any part of a word: with a 0 in front it also finds the code a scanner read with one more.
        keywords: item.barcode ? [`0${item.barcode}`] : undefined,
      })),
    [items, value],
  );
  return (
    <EntityPicker
      {...props}
      options={options}
      placeholder={placeholder ?? t("Select item")}
    />
  );
}
