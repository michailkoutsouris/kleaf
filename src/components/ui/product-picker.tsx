import { useMemo } from "react";

import { EntityPicker, type EntityPickerProps } from "@/components/ui/entity-picker";
import { t, useLanguage } from "@/lib/i18n";

/** A product, service or inventory item as the product picker lists it. */
export interface ProductPickerItem {
  id: string;
  name: string;
  /** SKU or code: first under the name, and searched like the name. */
  code?: string | null;
  /** More facts under the name (unit, stock, price), in this order; empty ones are skipped. */
  details?: Array<string | null | undefined | false>;
  inactive?: boolean;
}

type ProductPickerProps = Omit<EntityPickerProps, "options" | "searchPlaceholder" | "emptyLabel"> & { items: ProductPickerItem[] };

/**
 * THE product selector: every place that picks a product, a service or an inventory item (a
 * line, a component, a bundle item, a price tier) uses it, so all of them search and read alike.
 * To add on pick, pass no `value` and act in `onChange`.
 */
export function ProductPicker({ items, placeholder, ...props }: ProductPickerProps) {
  const language = useLanguage();
  const options = useMemo(
    () =>
      items.map((item) => ({
        value: item.id,
        label: item.name,
        description: [item.code, ...(item.details ?? []), item.inactive && t("Inactive")].filter(Boolean).join(" · ") || undefined,
      })),
    [items, language],
  );
  return (
    <EntityPicker
      {...props}
      options={options}
      placeholder={placeholder ?? t("Select item")}
      searchPlaceholder={t("Search...")}
      emptyLabel={t("No matches")}
    />
  );
}
