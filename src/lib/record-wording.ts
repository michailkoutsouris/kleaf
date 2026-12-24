import { t } from "@/lib/i18n";

/**
 * How each kind of record is worded wherever the window searches, picks,
 * adds, edits or deletes one, declared once per kind:
 * - `search`: its list table's search field and its picker's search box;
 * - `pick` and `none`: a domain picker's prompt and its empty list;
 * - `add`: the page's add button, the command palette's quick create, a
 *   picker's quick-add, and the add dialog's title and save button;
 * - `edit`: the row edit button and the edit dialog's title (its save button reads "Save changes");
 * - `delete`: the row delete button, actions menu entry and DeleteConfirmDialog title.
 * Full English keys per kind in sentence case, never a templated noun, so
 * every language words each kind in its own grammar. The fields a search
 * reads are declared beside the record (SEARCH_FIELDS, src/shared/search.ts);
 * a placeholder never lists them.
 */
export const RECORD_WORDING = {
  customer: { search: "Search customers", pick: "Pick a customer", none: "No customers yet", add: "Add customer", edit: "Edit customer", delete: "Delete customer" },
  inventory_supplier: { search: "Search suppliers", pick: "Pick a supplier", none: "No suppliers yet", add: "Add supplier", edit: "Edit supplier", delete: "Delete supplier" },
  inventory_item: { search: "Search items", add: "Add item", edit: "Edit item", delete: "Delete item" },
  stock_movement: { search: "Search stock movements" },
  // An item with no category is valid, so the unpicked field reads as that.
  inventory_category: { search: "Search categories", pick: "No category", none: "No categories yet", add: "Add category", edit: "Edit category", delete: "Delete category" },
  product_service: { search: "Search catalog", add: "Add catalog item", edit: "Edit catalog item", delete: "Delete catalog item" },
  vehicle: { search: "Search vehicles", pick: "Pick a vehicle", none: "No vehicles yet", add: "Add vehicle", edit: "Edit vehicle", delete: "Delete vehicle" },
  vehicle_check_in: { search: "Search the check-in log", add: "Check in a vehicle", delete: "Delete entry" },
  repair_order: { search: "Search repair orders", pick: "Pick a repair order", none: "No repair orders yet", add: "Add repair order", edit: "Edit repair order", delete: "Delete repair order" },
  job_hours: { search: "Search job hours", add: "Record hours", edit: "Edit hours", delete: "Delete hours" },
  rental_agreement: { search: "Search rentals", add: "Add rental", edit: "Edit rental", delete: "Delete rental" },
  vehicle_sales_listing: { search: "Search listings", add: "Add listing", edit: "Edit listing", delete: "Delete listing" },
  purchase_order: { search: "Search orders", add: "Add purchase order", edit: "Edit purchase order", delete: "Delete purchase order" },
  bill: { search: "Search expenses", add: "Add expense", edit: "Edit expense", delete: "Delete expense" },
  recurring_expense: { add: "Add recurring expense", edit: "Edit recurring expense", delete: "Delete recurring expense" },
  customer_sale: { search: "Search sales", add: "Record a sale", edit: "Edit sale", delete: "Delete sale" },
  recurring_sale: { add: "Add recurring sale", edit: "Edit recurring sale", delete: "Delete recurring sale" },
  payment: { add: "Record payment", edit: "Edit payment", delete: "Delete payment" },
  sale_return: { add: "Record return", delete: "Delete return" },
  quote: { search: "Search quotes", add: "Add quote", edit: "Edit quote", delete: "Delete quote" },
  invoice: { search: "Search invoices", delete: "Remove invoice" },
  fiscal_document: { add: "Record fiscal document", edit: "Edit fiscal document", delete: "Delete fiscal document" },
  price_list: { add: "New price list", edit: "Edit price list", delete: "Delete price list" },
  register_closure: { search: "Search closures", add: "Close the register", edit: "Edit register closure", delete: "Delete register closure" },
  location: { search: "Search locations", pick: "Pick a location", none: "No locations yet", add: "Add location", edit: "Edit location", delete: "Delete location" },
  booking: { search: "Search bookings", add: "Add booking", edit: "Edit booking", delete: "Delete booking" },
  personnel: { search: "Search personnel", pick: "Pick a staff member", none: "No personnel yet", add: "Add staff member", edit: "Edit staff member", delete: "Delete staff member" },
  work_shift: { add: "Add shift", edit: "Edit shift", delete: "Delete shift" },
  service_appointment: { search: "Search appointments", add: "Add appointment", edit: "Edit appointment", delete: "Delete appointment" },
  lead: { add: "Add lead", edit: "Edit lead", delete: "Delete lead" },
  calendar_event: { add: "Add event", edit: "Edit event", delete: "Delete event" },
  calendar_source: { add: "Add calendar", edit: "Edit calendar", delete: "Delete calendar" },
  staff_availability: { add: "Add closure", edit: "Edit closure", delete: "Delete closure" },
  report: { delete: "Delete report" },
  record_file: { add: "Add files", delete: "Delete file" },
} as const satisfies Record<string, { search?: string; pick?: string; none?: string; add?: string; edit?: string; delete?: string }>;

type Kind = keyof typeof RECORD_WORDING;
type KindWith<Key extends string> = { [K in Kind]: (typeof RECORD_WORDING)[K] extends Record<Key, string> ? K : never }[Kind];
export type AddKind = KindWith<"add">;
export type EditKind = KindWith<"add" | "edit">;

/** What adds a record of a kind: a page button, a quick create, a picker's quick-add. */
export const addWording = (kind: AddKind) => t(RECORD_WORDING[kind].add);

/** A domain picker's texts: its kind's prompt and search, and an empty list that says none exist yet or that the search matched none. */
export function pickerWording(kind: KindWith<"pick">, hasRecords: boolean) {
  const wording = RECORD_WORDING[kind];
  return {
    placeholder: t(wording.pick),
    searchPlaceholder: t(wording.search),
    emptyLabel: hasRecords ? t("No matches") : t(wording.none),
  };
}

/** A record dialog's title and save button: the kind's add label for a new record; its edit label and "Save changes" for a saved one. */
export function dialogWording(kind: EditKind, isNew: boolean) {
  const wording = RECORD_WORDING[kind];
  return isNew ? { title: t(wording.add), save: t(wording.add) } : { title: t(wording.edit), save: t("Save changes") };
}

export type DetailKind = "customer" | "inventory_supplier" | "vehicle";

/** One not-found wording shape for every record detail page (RecordDetailShell). */
export const DETAIL_NOT_FOUND: Record<DetailKind, { title: string; description: string; back: string }> = {
  customer: {
    title: "No customer found",
    description: "This customer record could not be located.",
    back: "Back to customers",
  },
  inventory_supplier: {
    title: "No supplier found",
    description: "This supplier record could not be located.",
    back: "Back to suppliers",
  },
  vehicle: {
    title: "No vehicle found",
    description: "This vehicle record could not be located.",
    back: "Back to vehicles",
  },
};
