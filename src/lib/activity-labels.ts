// History's words for a logged change: what happened and to which kind of record. The History
// page and the notices of an agent's changes (desktop/agent-notice.ts) both use them, each with
// its own `t`: the window's, or the main process's in the same language.
type Translate = (key: string) => string;

export const ENTITY_TYPE_LABELS: Record<string, string> = {
  customer: "Customer",
  customer_import: "Customer import",
  supplier_import: "Supplier import",
  catalog_import: "Catalog import",
  opening_stock_import: "Opening stock import",
  vehicle: "Vehicle",
  inventory_item: "Inventory item",
  inventory_supplier: "Supplier",
  inventory_category: "Category",
  product_service: "Product / service",
  customer_sale: "Sale",
  invoice: "Invoice",
  fiscal_document: "Recorded fiscal document",
  purchase_order: "Purchase order",
  service_appointment: "Appointment",
  repair_order: "Repair order",
  booking: "Booking",
  rental_agreement: "Rental",
  vehicle_sales_listing: "Vehicle listing",
  register_closure: "Register closure",
  settings: "Settings",
  personnel: "Personnel",
  work_shift: "Shift",
  location: "Location",
  quote: "Quote",
  lead: "Lead",
  lead_activity: "Lead activity",
  price_list: "Price list",
  recurring_expense: "Recurring expense",
  calendar_event: "Calendar event",
  calendar_source: "Calendar",
  vehicle_check_in: "Check-in entry",
  inventory_serial: "Serial number",
  product_component: "Product component",
  bundle_component: "Bundle component",
  product_supplier: "Supplier link",
};

/** A record type's name, such as "Customer", for `entity_type` (stored snake_case). */
export const activityEntityLabel = (type: string, t: Translate) => t(ENTITY_TYPE_LABELS[type] ?? type.replace(/_/g, " "));

export const ACTION_LABELS = { create: "Created", update: "Updated", delete: "Deleted", reverse: "Reversed" } as const;

/** Changes one agent made, oldest first, as the desktop shell hands them to the window. */
export type AgentActivity = {
  agent: string;
  changes: { id: string; action: string; entityType: string; entityLabel: string | null }[];
};

/** An agent's changes as one notice: a title, and the first three changes as History words them. */
export function agentActivityText({ agent, changes }: AgentActivity, t: Translate) {
  const title =
    changes.length === 1
      ? t("{{name}} made a change").replace("{{name}}", agent)
      : t("{{name}} made {{count}} changes").replace("{{name}}", agent).replace("{{count}}", String(changes.length));
  const lines = changes
    .slice(0, 3)
    .map((change) =>
      [t(ACTION_LABELS[change.action as keyof typeof ACTION_LABELS] ?? change.action), activityEntityLabel(change.entityType, t), change.entityLabel]
        .filter(Boolean)
        .join(" · "),
    );
  if (changes.length > 3) lines.push(t("and {{count}} more").replace("{{count}}", String(changes.length - 3)));
  return { title, body: lines.join("; ") };
}
