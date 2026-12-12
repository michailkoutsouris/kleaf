/**
 * How each kind of record is worded wherever the window searches for one:
 * its list table's search field and its picker's search box read the same
 * key. Full English keys per kind, never a templated noun, so every
 * language words each kind in its own grammar. The fields a search reads
 * are declared beside the record (SEARCH_FIELDS, src/shared/search.ts); a
 * placeholder never lists them.
 */
export const RECORD_WORDING = {
  customer: { search: "Search customers" },
  inventory_supplier: { search: "Search suppliers" },
  inventory_item: { search: "Search items" },
  stock_movement: { search: "Search stock movements" },
  product_service: { search: "Search catalog" },
  vehicle: { search: "Search vehicles" },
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
  location: { search: "Search locations" },
  booking: { search: "Search bookings" },
  personnel: { search: "Search personnel" },
  service_appointment: { search: "Search appointments" },
} as const satisfies Record<string, { search: string }>;
