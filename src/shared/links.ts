// Where a notice, a Needs attention item or a calendar event leads, as data:
// a target page (and the record it opens, for the targets that take one). The
// window turns a link into its route and button label (src/lib/toast-actions.ts),
// so the service and the business file never hold an in-app URL.

/** Targets that open one record: `id` is its public id (for `lots`, the item whose lots open). */
export const RECORD_LINK_TARGETS = ["customer", "supplier", "vehicle", "invoice", "lead", "lots"] as const;

export const LINK_TARGETS = [
  ...RECORD_LINK_TARGETS,
  "invoiceDrafts",
  "inventory",
  "catalog",
  "orders",
  "expenses",
  "sales",
  "quotes",
  "appointments",
  "calendar",
  "personnel",
  "locations",
  "registerClosures",
  "reports",
  "bookings",
  "history",
  "about",
  "businessProfile",
  // Tabs of Vehicles.
  "repairOrders",
  "jobHours",
  "workshopAppointments",
  "rentals",
  "listings",
  "checkInLog",
] as const;

export type LinkTarget = (typeof LINK_TARGETS)[number];

export type Link = { to: LinkTarget; id?: string };
