import { t } from "@/lib/i18n";

/**
 * How each kind of record is worded wherever the window searches or picks
 * one: its list table's search field and its picker's search box read the
 * same key, and a domain picker reads its prompt (`pick`) and its empty list
 * (`none`) here too. Full English keys per kind, never a templated noun, so every
 * language words each kind in its own grammar. The fields a search reads
 * are declared beside the record (SEARCH_FIELDS, src/shared/search.ts); a
 * placeholder never lists them.
 */
export const RECORD_WORDING = {
  customer: { search: "Search customers", pick: "Pick a customer", none: "No customers yet" },
  inventory_supplier: { search: "Search suppliers", pick: "Pick a supplier", none: "No suppliers yet" },
  inventory_item: { search: "Search items" },
  stock_movement: { search: "Search stock movements" },
  // An item with no category is valid, so the unpicked field reads as that.
  inventory_category: { search: "Search categories", pick: "No category", none: "No categories yet" },
  product_service: { search: "Search catalog" },
  vehicle: { search: "Search vehicles", pick: "Pick a vehicle", none: "No vehicles yet" },
  vehicle_check_in: { search: "Search the check-in log" },
  repair_order: { search: "Search repair orders" },
  rental_agreement: { search: "Search rentals" },
  vehicle_sales_listing: { search: "Search listings" },
  purchase_order: { search: "Search orders" },
  bill: { search: "Search expenses" },
  customer_sale: { search: "Search sales" },
  quote: { search: "Search quotes" },
  invoice: { search: "Search invoices" },
  register_closure: { search: "Search closures" },
  location: { search: "Search locations", pick: "Pick a location", none: "No locations yet" },
  booking: { search: "Search bookings" },
  personnel: { search: "Search personnel", pick: "Pick a staff member", none: "No personnel yet" },
  service_appointment: { search: "Search appointments" },
} as const satisfies Record<string, { search: string; pick?: string; none?: string }>;

type PickerKind = { [K in keyof typeof RECORD_WORDING]: (typeof RECORD_WORDING)[K] extends { pick: string } ? K : never }[keyof typeof RECORD_WORDING];

/** A domain picker's texts: its kind's prompt and search, and an empty list that says none exist yet or that the search matched none. */
export function pickerWording(kind: PickerKind, hasRecords: boolean) {
  const wording = RECORD_WORDING[kind];
  return {
    placeholder: t(wording.pick),
    searchPlaceholder: t(wording.search),
    emptyLabel: hasRecords ? t("No matches") : t(wording.none),
  };
}
