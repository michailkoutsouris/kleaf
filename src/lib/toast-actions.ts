// Where the window leads from a toast, a notification, a Needs attention item
// or a calendar event. The service and the business file only hold a link
// (src/shared/links.ts: a target and, for some, a record id); this module is the
// one place that turns it into an in-app route, using only routes and query
// parameters the pages already read, and the button's label (an English key:
// the toast and the notification center translate it when they show it, so
// history follows the window's language).
import type { Link, LinkTarget } from "@/shared/links";
import type { LinkAction, ToastAction } from "@/lib/toast";

type Resolved = { label: string; to: string };
const page = (label: string, to: string) => (): Resolved => ({ label, to });
const record = (label: string, to: (id: string) => string) => (id: string): Resolved => ({ label, to: to(id) });

const TARGETS: Record<LinkTarget, (id: string) => Resolved> = {
  customer: record("Open customer", (id) => `/operations/customers/customer/${id}`),
  supplier: record("Open supplier", (id) => `/operations/suppliers-orders/supplier/${id}`),
  vehicle: record("Open vehicle", (id) => `/operations/vehicles/vehicle/${id}`),
  invoice: record("View invoice", (id) => `/operations/invoicing?invoice=${id}`),
  lead: record("Open lead", (id) => `/operations/crm?lead=${id}`),
  // The item's lot register, on Inventory.
  lots: record("Open lots", (id) => `/operations/inventory?lots=${id}`),
  inventory: page("Open inventory", "/operations/inventory"),
  catalog: page("Open catalog", "/operations/products-services"),
  orders: page("Open orders", "/operations/suppliers-orders?tab=orders"),
  expenses: page("Open expenses", "/operations/suppliers-orders?tab=bills"),
  sales: page("View sales", "/operations/sales"),
  quotes: page("Open quotes", "/operations/quotes"),
  appointments: page("Open appointments", "/operations/appointments"),
  calendar: page("Open calendar", "/operations/calendar"),
  personnel: page("Open personnel", "/operations/personnel"),
  locations: page("Open locations", "/operations/locations"),
  registerClosures: page("Open register closures", "/operations/register-closure"),
  reports: page("Open reports", "/operations/reports"),
  bookings: page("Open bookings", "/operations/accommodation"),
  history: page("Open History", "/operations/history"),
  // Settings with About open: the version, the last update check and Restart to update.
  about: page("About kleaf", "/settings/organization?tab=settings-about"),
  businessProfile: page("Business profile", "/settings/organization"),
  repairOrders: page("Open repair orders", "/operations/vehicles?tab=repair-orders"),
  workshopAppointments: page("Open appointments", "/operations/vehicles?tab=appointments"),
  rentals: page("Open rentals", "/operations/vehicles?tab=rentals"),
  listings: page("Open listings", "/operations/vehicles?tab=listings"),
  checkInLog: page("Open check-in log", "/operations/vehicles?tab=check-in-log"),
};

/** A link's in-app route and label. */
export const resolveLink = ({ to, id = "" }: Link): Resolved => TARGETS[to](encodeURIComponent(id));

/** A toast action that follows `link`; the notification history keeps the link, not the route. */
const follow = (link: Link): LinkAction => ({ ...resolveLink(link), link });

const VEHICLE_TABS = {
  "repair-orders": "repairOrders",
  appointments: "workshopAppointments",
  rentals: "rentals",
  listings: "listings",
  "check-in-log": "checkInLog",
} as const satisfies Record<string, LinkTarget>;

export const toastLinks = {
  customer: (customerId: string) => follow({ to: "customer", id: customerId }),
  supplier: (supplierId: string) => follow({ to: "supplier", id: supplierId }),
  vehicle: (vehicleId: string) => follow({ to: "vehicle", id: vehicleId }),
  invoice: (invoiceId: string) => follow({ to: "invoice", id: invoiceId }),
  lead: (leadId: string) => follow({ to: "lead", id: leadId }),
  inventory: () => follow({ to: "inventory" }),
  catalog: () => follow({ to: "catalog" }),
  orders: () => follow({ to: "orders" }),
  expenses: () => follow({ to: "expenses" }),
  sales: () => follow({ to: "sales" }),
  quotes: () => follow({ to: "quotes" }),
  appointments: () => follow({ to: "appointments" }),
  calendar: () => follow({ to: "calendar" }),
  personnel: () => follow({ to: "personnel" }),
  locations: () => follow({ to: "locations" }),
  registerClosures: () => follow({ to: "registerClosures" }),
  reports: () => follow({ to: "reports" }),
  bookings: () => follow({ to: "bookings" }),
  /** A vehicle record without a page of its own opens its tab on Vehicles. */
  vehicleTab: (tab: keyof typeof VEHICLE_TABS) => follow({ to: VEHICLE_TABS[tab] }),
  /** A deletion or change can be reversed from History. */
  history: () => follow({ to: "history" }),
  about: () => follow({ to: "about" }),
  businessProfile: () => follow({ to: "businessProfile" }),
};

/** Runs the failed operation again (live only: history cannot keep a callback). */
export const retryAction = (onClick: () => void): ToastAction => ({ label: "Try again", onClick });
