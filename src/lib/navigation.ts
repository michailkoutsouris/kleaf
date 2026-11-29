// The sidebar's contents: every module, grouped, so any screen is one click
// away. Groups and their items are ordered by how often a small business
// reaches for them (selling first, setup-like records last). Labels are
// translation keys.
import { Home, type LucideIcon } from "@/components/ui/phosphor-icons";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";

export type NavItem = {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Older addresses of the same page. */
  aliases?: string[];
};

export type NavGroup = {
  id: string;
  /** No label: the group has no heading (the dashboard, alone at the top). */
  label?: string;
  items: NavItem[];
};

export const DASHBOARD_PATH = "/dashboard";

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "home",
    items: [{ path: DASHBOARD_PATH, label: "Dashboard", icon: Home }],
  },
  {
    id: "sales",
    label: "Sales",
    items: [
      { path: "/operations/sales", label: "Sales", icon: OPERATION_MODULE_ICONS.sales },
      { path: "/operations/invoicing", label: "Invoicing", icon: OPERATION_MODULE_ICONS.invoicing },
      { path: "/operations/quotes", label: "Quotes", icon: OPERATION_MODULE_ICONS.quotes },
      { path: "/operations/customers", label: "Customers", icon: OPERATION_MODULE_ICONS.customers },
      { path: "/operations/crm", label: "CRM", icon: OPERATION_MODULE_ICONS.crm },
      { path: "/operations/register-closure", label: "Register Closure", icon: OPERATION_MODULE_ICONS["register-closure"] },
    ],
  },
  {
    id: "stock",
    label: "Stock",
    items: [
      { path: "/operations/products-services", label: "Products & Services", icon: OPERATION_MODULE_ICONS["products-services"] },
      { path: "/operations/inventory", label: "Inventory", icon: OPERATION_MODULE_ICONS.inventory },
    ],
  },
  {
    id: "purchasing",
    label: "Purchasing",
    items: [
      {
        path: "/operations/suppliers-orders",
        label: "Suppliers & Orders",
        icon: OPERATION_MODULE_ICONS["suppliers-orders"],
        aliases: ["/operations/procurement", "/operations/suppliers", "/operations/purchase-orders"],
      },
    ],
  },
  {
    id: "schedule",
    label: "Schedule",
    items: [
      { path: "/operations/calendar", label: "Calendar", icon: OPERATION_MODULE_ICONS.calendar },
      { path: "/operations/appointments", label: "Appointments", icon: OPERATION_MODULE_ICONS.appointments },
    ],
  },
  {
    id: "workshop",
    label: "Workshop",
    items: [{ path: "/operations/vehicles", label: "Vehicles", icon: OPERATION_MODULE_ICONS.vehicles }],
  },
  {
    id: "stays",
    label: "Stays",
    items: [{ path: "/operations/accommodation", label: "Accommodation", icon: OPERATION_MODULE_ICONS.accommodation }],
  },
  {
    id: "business",
    label: "Business",
    items: [
      { path: "/operations/reports", label: "Reports", icon: OPERATION_MODULE_ICONS.reports },
      { path: "/operations/history", label: "History", icon: OPERATION_MODULE_ICONS.history },
      { path: "/operations/personnel", label: "Working Personnel", icon: OPERATION_MODULE_ICONS.personnel },
      { path: "/operations/locations", label: "Locations", icon: OPERATION_MODULE_ICONS.locations },
    ],
  },
];

/** The modules in sidebar order, without the dashboard: what the number shortcuts count. */
export const NAV_MODULES: NavItem[] = NAV_GROUPS.flatMap((group) => group.items).filter(
  (item) => item.path !== DASHBOARD_PATH,
);

const under = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

/** Whether `pathname` is the item's page or a page under it (a customer's page is under Customers). */
export const isNavItemActive = (pathname: string, item: NavItem) =>
  under(pathname, item.path) || (item.aliases ?? []).some((alias) => under(pathname, alias));

/**
 * The page's landscape: `public/page-images/<slug>.jpg`, shown top-left in
 * the page panel (PageImage). A module's slug is the last part of its path
 * (Suppliers & Orders → "suppliers-orders"); a record's page uses its
 * module's picture. Null where a page has none.
 */
export const pageImageSlug = (pathname: string): string | null => {
  if (under(pathname, "/settings")) return "settings";
  const item = NAV_GROUPS.flatMap((group) => group.items).find((entry) => isNavItemActive(pathname, entry));
  return item ? (item.path.split("/").pop() ?? null) : null;
};
