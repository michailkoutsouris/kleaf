// Where the window leads from a toast, a notification, a Needs attention item
// or a calendar event. The service and the business file only hold a link
// (src/shared/links.ts: a target and, for some, a record id); this module is the
// one place that turns it into an in-app route, using only routes and query
// parameters the pages already read, and the button's label (an English key:
// the toast and the notification center translate it when they show it, so
// history follows the window's language). Addresses come from lib/modules.ts.
import type { Link, LinkTarget } from "@/shared/links";
import type { LinkAction, ToastAction } from "@/lib/toast";
import { modulePath, recordPath, type ModuleTabId, type RecordModuleId } from "@/lib/modules";

type Resolved = { label: string; to: string };
const page = (label: string, to: string) => (): Resolved => ({ label, to });
const record = (label: string, module: RecordModuleId) => (id: string): Resolved => ({ label, to: recordPath(module, id) });

const TARGETS: Record<LinkTarget, (id: string) => Resolved> = {
  customer: record("Open customer", "customers"),
  supplier: record("Open supplier", "suppliers-orders"),
  vehicle: record("Open vehicle", "vehicles"),
  invoice: record("View invoice", "invoicing"),
  lead: record("Open lead", "crm"),
  // The item's lot register, on Inventory.
  lots: record("Open lots", "inventory"),
  inventory: page("Open inventory", modulePath("inventory")),
  catalog: page("Open catalog", modulePath("products-services")),
  orders: page("Open orders", modulePath("suppliers-orders", "orders")),
  expenses: page("Open expenses", modulePath("suppliers-orders", "expenses")),
  sales: page("View sales", modulePath("sales")),
  quotes: page("Open quotes", modulePath("quotes")),
  appointments: page("Open appointments", modulePath("appointments")),
  calendar: page("Open calendar", modulePath("calendar")),
  personnel: page("Open personnel", modulePath("personnel")),
  locations: page("Open locations", modulePath("locations")),
  registerClosures: page("Open register closures", modulePath("register-closure")),
  reports: page("Open reports", modulePath("reports")),
  bookings: page("Open bookings", modulePath("accommodation")),
  history: page("Open History", modulePath("history")),
  // Settings with About open: the version, the last update check and Restart to update.
  about: page("About kleaf", modulePath("settings", "about")),
  businessProfile: page("Business profile", modulePath("settings")),
  repairOrders: page("Open repair orders", modulePath("vehicles", "repair-orders")),
  workshopAppointments: page("Open appointments", modulePath("vehicles", "appointments")),
  rentals: page("Open rentals", modulePath("vehicles", "rentals")),
  listings: page("Open listings", modulePath("vehicles", "listings")),
  checkInLog: page("Open check-in log", modulePath("vehicles", "check-in-log")),
};

/** A link's in-app route and label. */
export const resolveLink = ({ to, id = "" }: Link): Resolved => TARGETS[to](id);

/** A toast action that follows `link`; the notification history keeps the link, not the route. */
const follow = (link: Link): LinkAction => ({ ...resolveLink(link), link });

const VEHICLE_TABS = {
  "repair-orders": "repairOrders",
  appointments: "workshopAppointments",
  rentals: "rentals",
  listings: "listings",
  "check-in-log": "checkInLog",
} as const satisfies Partial<Record<ModuleTabId<"vehicles">, LinkTarget>>;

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
