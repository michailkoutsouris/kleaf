// The related actions toasts carry (see `ToastAction` in hooks/use-toast.ts): one
// builder per place a toast can lead, using only routes and query parameters the
// pages already read. A record with a page of its own opens it; one without opens
// its list. Labels are English keys: the toast and the notification center
// translate them when they show them, so history follows the window's language.
import type { ToastAction } from "@/hooks/use-toast";

const id = (value: string) => encodeURIComponent(value);
const link = (label: string, to: string): ToastAction => ({ label, to });

export const toastLinks = {
  customer: (customerId: string) => link("Open customer", `/operations/customers/customer/${id(customerId)}`),
  supplier: (supplierId: string) => link("Open supplier", `/operations/suppliers-orders/supplier/${id(supplierId)}`),
  vehicle: (vehicleId: string) => link("Open vehicle", `/operations/vehicles/vehicle/${id(vehicleId)}`),
  invoice: (invoiceId: string) => link("View invoice", `/operations/invoicing?invoice=${id(invoiceId)}`),
  lead: (leadId: string) => link("Open lead", `/operations/crm?lead=${id(leadId)}`),
  inventory: () => link("Open inventory", "/operations/inventory"),
  catalog: () => link("Open catalog", "/operations/products-services"),
  orders: () => link("Open orders", "/operations/suppliers-orders?tab=orders"),
  expenses: () => link("Open expenses", "/operations/suppliers-orders?tab=bills"),
  sales: () => link("View sales", "/operations/sales"),
  quotes: () => link("Open quotes", "/operations/quotes"),
  appointments: () => link("Open appointments", "/operations/appointments"),
  calendar: () => link("Open calendar", "/operations/calendar"),
  personnel: () => link("Open personnel", "/operations/personnel"),
  locations: () => link("Open locations", "/operations/locations"),
  registerClosures: () => link("Open register closures", "/operations/register-closure"),
  reports: () => link("Open reports", "/operations/reports"),
  bookings: () => link("Open bookings", "/operations/accommodation"),
  /** A vehicle record without a page of its own opens its tab on Vehicles. */
  vehicleTab: (tab: keyof typeof VEHICLE_TABS) => link(VEHICLE_TABS[tab], `/operations/vehicles?tab=${tab}`),
  /** A deletion or change can be reversed from History. */
  history: () => link("Open History", "/operations/history"),
  /** Settings with About open: the version, the last update check and Restart to update. */
  about: () => link("About kleaf", "/settings/organization?tab=settings-about"),
};

const VEHICLE_TABS = {
  "repair-orders": "Open repair orders",
  appointments: "Open appointments",
  rentals: "Open rentals",
  listings: "Open listings",
  "check-in-log": "Open check-in log",
} as const;

/** Runs the failed operation again (live only: history cannot keep a callback). */
export const retryAction = (onClick: () => void): ToastAction => ({ label: "Try again", onClick });
