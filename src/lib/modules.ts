// The one list of the app's pages ("modules"): where each lives, what it is
// called (a translation key), its icon, the tabs its address can open, how one
// of its records is addressed, and where it sits in the sidebar. App's routes,
// the sidebar, the command palette, the window title, toast and notification
// links and History all read it, so a page is added or moved here once.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { TileFilters } from "@/components/ui/data-table/tile-filters";

import {
  ArrowCounterClockwiseIcon,
  BuildingApartmentIcon,
  CalendarCheckIcon,
  CalendarIcon,
  CarIcon,
  CashRegisterIcon,
  ChartBarIcon,
  ClipboardTextIcon,
  GearIcon,
  HandshakeIcon,
  HouseIcon,
  IdentificationCardIcon,
  InvoiceIcon,
  MapPinIcon,
  PackageIcon,
  ReceiptIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  StorefrontIcon,
  TagIcon,
  TruckIcon,
  UsersIcon,
  WarehouseIcon,
  CalendarPlusIcon,
  BuildingsIcon,
  type PhosphorIcon,
} from "@/components/ui/phosphor-icons";
import { desktop } from "@/lib/desktop";
import { AGENT_AREAS, type AgentArea } from "@/shared/agent-access";
import { RECORD_WORDING } from "@/lib/record-wording";

/** What the command palette matches a page or tab by. */
type PaletteEntry = { description?: string; keywords: readonly string[] };

/** `desktopOnly`: the tab needs the desktop shell, so the dev web build leaves it out. */
type ModuleTab = { id: string; label: string; palette?: PaletteEntry; desktopOnly?: true };

type ModuleDefinition = {
  path: string;
  /** Translation key: the sidebar, the palette and the window title. */
  label: string;
  icon: PhosphorIcon;
  /** The sidebar group; none for a page reached another way (Settings). */
  group?: NavGroupId;
  /** Tabs the address opens with `?tab=`; the first is the default and is left out of the address. */
  tabs?: readonly ModuleTab[];
  /** How one record is addressed: its own page (`path/segment/:id`) or a query parameter the page opens it from. */
  record?: { segment: string } | { param: string };
  /** What its records are called as a group (the palette's search results), when not the module's label. */
  recordsLabel?: string;
  palette?: PaletteEntry;
};

// The sidebar's groups: Home, then the areas an agent grant switches on or off
// (AGENT_AREAS, src/shared/agent-access.ts), which name the groups and order them.
const NAV_GROUP_LABELS = {
  home: undefined,
  sales: "Sales",
  stock: "Stock",
  purchasing: "Purchasing",
  schedule: "Schedule",
  workshop: "Workshop",
  stays: "Stays",
  business: "Business",
} as const satisfies Record<"home" | AgentArea, string | undefined>;
type NavGroupId = keyof typeof NAV_GROUP_LABELS;

/** An agent area's name: its sidebar group's label (a translation key). */
export const agentAreaLabel = (area: AgentArea): string => NAV_GROUP_LABELS[area];

// In sidebar order: groups and their items by how often a small business
// reaches for them (selling first, setup-like records last).
export const MODULES = {
  dashboard: {
    path: "/dashboard",
    label: "Dashboard",
    icon: HouseIcon,
    group: "home",
    palette: { description: "View overview and statistics", keywords: ["dashboard", "home", "overview", "stats"] },
  },
  sales: {
    path: "/operations/sales",
    label: "Sales",
    icon: ShoppingCartIcon,
    group: "sales",
    tabs: [
      { id: "ledger", label: "Sales ledger" },
      { id: "receivables", label: "Receivables" },
      { id: "tax", label: "Tax summary" },
      { id: "profit", label: "Profit", palette: { description: "Sales less what the goods cost, by item, customer and month", keywords: ["profit", "margin", "cost", "earnings"] } },
    ],
    palette: { description: "Track and analyze customer sales transactions", keywords: ["sales", "operations", "revenue", "pos"] },
  },
  invoicing: {
    path: "/operations/invoicing",
    label: "Invoicing",
    icon: InvoiceIcon,
    group: "sales",
    record: { param: "invoice" },
    palette: { description: "Preview and download generated invoice documents", keywords: ["invoices", "invoice", "pdf", "billing", "operations"] },
  },
  quotes: {
    path: "/operations/quotes",
    label: "Quotes",
    icon: TagIcon,
    group: "sales",
    palette: { description: "Prepare price offers and convert them into sales", keywords: ["quote", "quotes", "offer", "proposal", "προσφορά", "operations"] },
  },
  customers: {
    path: "/operations/customers",
    label: "Customers",
    icon: UsersIcon,
    group: "sales",
    record: { segment: "customer" },
    palette: { description: "Manage customer information", keywords: ["customers", "clients", "contacts"] },
  },
  crm: {
    path: "/operations/crm",
    label: "CRM",
    icon: HandshakeIcon,
    group: "sales",
    record: { param: "lead" },
    palette: { description: "Track sales leads through the pipeline", keywords: ["crm", "lead", "leads", "pipeline", "ευκαιρία", "operations"] },
  },
  "register-closure": {
    path: "/operations/register-closure",
    label: "Register closure",
    icon: CashRegisterIcon,
    group: "sales",
    palette: { description: "Daily register reconciliation", keywords: ["register", "closure", "cash", "reconciliation", "daily", "store", "revenue", "income"] },
  },
  "products-services": {
    path: "/operations/products-services",
    label: "Products & Services",
    icon: StorefrontIcon,
    group: "stock",
    tabs: [
      { id: "catalog", label: "Store catalog" },
      { id: "templates", label: "Template library" },
    ],
    palette: { keywords: ["products", "services", "catalog", "prices"] },
  },
  inventory: {
    path: "/operations/inventory",
    label: "Inventory",
    icon: WarehouseIcon,
    group: "stock",
    // An item's lot register.
    record: { param: "lots" },
    recordsLabel: "Inventory items",
    tabs: [
      { id: "items", label: "Inventory items" },
      { id: "categories", label: "Categories" },
      { id: "movements", label: "Stock movements" },
      { id: "counts-due", label: "Counts due" },
    ],
    palette: { description: "Manage inventory items", keywords: ["inventory", "stock", "items", "products"] },
  },
  "suppliers-orders": {
    path: "/operations/suppliers-orders",
    label: "Suppliers & Orders",
    icon: TruckIcon,
    group: "purchasing",
    record: { segment: "supplier" },
    recordsLabel: "Suppliers",
    tabs: [
      { id: "suppliers", label: "Suppliers" },
      { id: "orders", label: "Purchase orders" },
      { id: "expenses", label: "Expenses", palette: { description: "Manage expenses", keywords: ["bills", "expenses", "costs"] } },
    ],
    palette: { description: "Manage suppliers and purchase orders", keywords: ["suppliers", "vendors", "orders", "purchase"] },
  },
  calendar: {
    path: "/operations/calendar",
    label: "Calendar",
    icon: CalendarIcon,
    group: "schedule",
    palette: { description: "Plan and review operational dates across every module", keywords: ["calendar", "schedule", "events", "timeline", "operations"] },
  },
  appointments: {
    path: "/operations/appointments",
    label: "Appointments",
    icon: CalendarCheckIcon,
    group: "schedule",
    tabs: [
      { id: "appointments", label: "Appointments" },
      { id: "topics", label: "Appointment topics" },
      { id: "schedule-settings", label: "Schedule settings" },
    ],
    palette: {
      description: "Schedule service appointments and set up appointment topics",
      keywords: ["appointments", "schedule", "service", "Appointment topics", "operations"],
    },
  },
  vehicles: {
    path: "/operations/vehicles",
    label: "Vehicles",
    icon: CarIcon,
    group: "workshop",
    record: { segment: "vehicle" },
    tabs: [
      { id: "vehicles", label: "Vehicles" },
      { id: "repair-orders", label: "Repair orders" },
      { id: "job-hours", label: "Job hours" },
      { id: "appointments", label: "Appointments" },
      { id: "rentals", label: "Rentals" },
      { id: "listings", label: "Sales listings" },
      { id: "check-in-log", label: "Check-in log" },
    ],
    palette: { keywords: ["vehicles", "cars", "fleet", "workshop"] },
  },
  accommodation: {
    path: "/operations/accommodation",
    label: "Accommodation",
    icon: BuildingApartmentIcon,
    group: "stays",
    palette: { description: "Manage accommodation bookings", keywords: ["accommodation", "bookings", "reservations", "hotel"] },
  },
  reports: {
    path: "/operations/reports",
    label: "Reports",
    icon: ChartBarIcon,
    group: "business",
    palette: { keywords: ["reports", "charts", "analytics"] },
  },
  history: {
    path: "/operations/history",
    label: "History",
    icon: ArrowCounterClockwiseIcon,
    group: "business",
    palette: { keywords: ["history", "activity", "undo", "reverse"] },
  },
  personnel: {
    path: "/operations/personnel",
    label: "Working personnel",
    icon: IdentificationCardIcon,
    group: "business",
    tabs: [
      { id: "team", label: "Team" },
      { id: "shifts", label: "Shifts" },
      { id: "job-titles", label: "Job titles" },
    ],
    palette: { keywords: ["personnel", "staff", "employees", "shifts"] },
  },
  locations: {
    path: "/operations/locations",
    label: "Locations",
    icon: MapPinIcon,
    group: "business",
    palette: { description: "Warehouses, stores and business sites", keywords: ["locations", "warehouse", "store", "site", "branch"] },
  },
  settings: {
    path: "/settings/organization",
    label: "Settings",
    icon: GearIcon,
    tabs: [
      { id: "business", label: "Business" },
      { id: "documents", label: "Documents and taxes" },
      { id: "computer", label: "This computer" },
      { id: "security", label: "Security and data" },
      // Agents need the desktop app's local connector.
      { id: "agents", label: "Agents", desktopOnly: true },
      { id: "about", label: "About" },
    ],
  },
} as const satisfies Record<string, ModuleDefinition>;

export type ModuleId = keyof typeof MODULES;
type ModuleWith<Key extends string> = { [Id in ModuleId]: (typeof MODULES)[Id] extends Record<Key, unknown> ? Id : never }[ModuleId];
/** A module whose address opens tabs. */
export type TabbedModuleId = ModuleWith<"tabs">;
export type ModuleTabId<Id extends TabbedModuleId> = (typeof MODULES)[Id]["tabs"][number]["id"];
/** A module that addresses one record. */
export type RecordModuleId = ModuleWith<"record">;

const definition = (id: ModuleId): ModuleDefinition => MODULES[id];

export const DASHBOARD_PATH = MODULES.dashboard.path;

/** A module's address, on `tab` when given (the default tab is the bare address). */
export function modulePath<Id extends ModuleId>(
  id: Id,
  tab?: Id extends TabbedModuleId ? ModuleTabId<Id> : never,
): string {
  const { path, tabs } = definition(id);
  return tab && tab !== tabs?.[0]?.id ? `${path}?tab=${tab}` : path;
}

/** The address that opens one record of `id`. */
export function recordPath(id: RecordModuleId, recordId: string): string {
  const { path, record } = definition(id);
  const encoded = encodeURIComponent(recordId);
  if (!record) return path;
  return "segment" in record ? `${path}/${record.segment}/${encoded}` : `${path}?${record.param}=${encoded}`;
}

/** The route pattern of a module's record page (`:id` is the record's public id), for the modules that have one. */
export const recordRoute = (id: RecordModuleId): string | undefined => {
  const { path, record } = definition(id);
  return record && "segment" in record ? `${path}/${record.segment}/:id` : undefined;
};

/** The module a pathname belongs to (a record's page belongs to its list's module). */
export function moduleForPath(pathname: string): ModuleId | undefined {
  return (Object.keys(MODULES) as ModuleId[]).find((id) => pathname === MODULES[id].path || pathname.startsWith(`${MODULES[id].path}/`));
}

export type NavItem = { id: ModuleId; path: string; label: string; icon: PhosphorIcon };
export type NavGroup = { id: NavGroupId; label?: string; items: NavItem[] };

const navItem = (id: ModuleId): NavItem => ({ id, path: MODULES[id].path, label: MODULES[id].label, icon: MODULES[id].icon });

export const NAV_GROUPS: NavGroup[] = (["home", ...AGENT_AREAS] as const).map((group) => ({
  id: group,
  label: NAV_GROUP_LABELS[group],
  items: (Object.keys(MODULES) as ModuleId[]).filter((id) => definition(id).group === group).map(navItem),
}));

/** The modules in sidebar order, without the dashboard: what the number shortcuts count. */
export const NAV_MODULES: NavItem[] = NAV_GROUPS.flatMap((group) => group.items).filter((item) => item.path !== DASHBOARD_PATH);

/** Whether `pathname` is the item's page or a page under it (a customer's page is under Customers). */
export const isNavItemActive = (pathname: string, item: NavItem) =>
  pathname === item.path || pathname.startsWith(`${item.path}/`);

/** Every page and tab the palette offers: the sidebar's modules, then the tabs that name themselves for it. */
export const PALETTE_PAGES = NAV_GROUPS.flatMap((group) => group.items).flatMap((item) => {
  const { palette, tabs } = definition(item.id);
  const page = { id: item.id, label: item.label, icon: item.icon, to: item.path, description: palette?.description, keywords: palette?.keywords ?? [] };
  const tabPages = (tabs ?? []).flatMap((tab) =>
    tab.palette
      ? [{ id: `${item.id}:${tab.id}`, label: tab.label, icon: item.icon, to: `${item.path}?tab=${tab.id}`, description: tab.palette.description, keywords: tab.palette.keywords }]
      : [],
  );
  return [page, ...tabPages];
});

/** A module's records as a group, for search results: the module's icon and what its records are called. */
export const moduleRecords = (id: ModuleId) => {
  const { icon, label, recordsLabel } = definition(id);
  return { icon, label: recordsLabel ?? label };
};

/** The records the dashboard and the palette start; each opens its form on its page. */
export const QUICK_CREATE = {
  sale: { label: RECORD_WORDING.customer_sale.add, description: "Record a new sale", icon: ShoppingBagIcon, to: modulePath("sales"), keywords: ["add", "new", "sale", "income", "create"] },
  closure: { label: RECORD_WORDING.register_closure.add, description: "Daily register reconciliation", icon: CashRegisterIcon, to: modulePath("register-closure"), keywords: ["add", "new", "closure", "register", "cash", "create"] },
  order: { label: RECORD_WORDING.purchase_order.add, description: "Create a new purchase order", icon: ClipboardTextIcon, to: modulePath("suppliers-orders", "orders"), keywords: ["add", "new", "purchase", "order", "po", "create"] },
  bill: { label: RECORD_WORDING.bill.add, description: "Record a new expense", icon: ReceiptIcon, to: modulePath("suppliers-orders", "expenses"), keywords: ["add", "new", "bill", "expense", "create"] },
  supplier: { label: RECORD_WORDING.inventory_supplier.add, description: "Add a new supplier", icon: BuildingsIcon, to: modulePath("suppliers-orders"), keywords: ["add", "new", "supplier", "vendor", "create"] },
  item: { label: RECORD_WORDING.inventory_item.add, description: "Add a new inventory item", icon: PackageIcon, to: modulePath("inventory"), keywords: ["add", "new", "inventory", "item", "stock", "create"] },
  booking: { label: RECORD_WORDING.booking.add, description: "Create a new booking", icon: CalendarPlusIcon, to: modulePath("accommodation"), keywords: ["add", "new", "booking", "reservation", "create"] },
} as const;

export type QuickCreateId = keyof typeof QUICK_CREATE;

/** The record's page with its form open, as Link props: `<Link {...quickCreate("bill")}>` or `navigate(to, { state })`. */
export const quickCreate = (id: QuickCreateId) => ({ to: QUICK_CREATE[id].to, state: { create: id } });

/**
 * Opens a form when the page was reached through quickCreate. The request is
 * dropped from the history entry at once, so going back does not reopen it.
 */
export function useQuickCreate(handlers: Partial<Record<QuickCreateId, () => void>>) {
  const location = useLocation();
  const navigate = useNavigate();
  const requested = (location.state as { create?: QuickCreateId } | null)?.create;
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    if (!requested) return;
    latest.current[requested]?.();
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [requested, navigate, location.pathname, location.search, location.key]);
}

/**
 * A module tab opened with its table's column filters set, as Link props:
 * `<Link {...moduleFilters("suppliers-orders", "expenses", BILL_FILTERS.owing)}>`. The page
 * applies them through its filterRequest with useRequestedFilters.
 */
export const moduleFilters = <Id extends TabbedModuleId>(id: Id, tab: ModuleTabId<Id>, filters: TileFilters) => ({
  to: modulePath(id, tab as Id extends TabbedModuleId ? ModuleTabId<Id> : never),
  state: { filters },
});

/** Hands the filters a moduleFilters link carried to the page once, then drops them from the history entry. */
export function useRequestedFilters(apply: (filters: TileFilters) => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const requested = (location.state as { filters?: TileFilters } | null)?.filters;
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    if (!requested) return;
    latest.current(requested);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [requested, navigate, location.pathname, location.search, location.key]);
}

/** The tabs a module shows here: a desktop-only tab is left out of the dev web build. */
const shownTabs = (id: TabbedModuleId): readonly ModuleTab[] =>
  (definition(id).tabs ?? []).filter((tab) => desktop || !tab.desktopOnly);

/**
 * The page's tab from `?tab=`, the setter that keeps it there (an unknown or
 * hidden tab reads as the default), and the tabs the page shows.
 */
export function useModuleTab<Id extends TabbedModuleId>(id: Id) {
  const tabs = useMemo(() => shownTabs(id), [id]);
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab = (tabs.find((entry) => entry.id === requested) ?? tabs[0]).id as ModuleTabId<Id>;
  const setTab = useCallback(
    (next: ModuleTabId<Id>) =>
      setSearchParams(
        (params) => {
          if (next === tabs[0].id) params.delete("tab");
          else params.set("tab", next);
          return params;
        },
        { replace: true },
      ),
    [setSearchParams, tabs],
  );
  return [tab, setTab, tabs as readonly (ModuleTab & { id: ModuleTabId<Id> })[]] as const;
}

/**
 * Opens the record a link points at (`recordPath` with a query parameter) once
 * the page's records hold it, then drops the parameter, so closing it stays closed.
 */
export function useLinkedRecord<Row>(id: RecordModuleId, rows: readonly Row[] | undefined, idOf: (row: Row) => string, open: (row: Row) => void) {
  const record = definition(id).record;
  const param = record && "param" in record ? record.param : "";
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedId = searchParams.get(param);
  const latest = useRef({ idOf, open });
  latest.current = { idOf, open };
  useEffect(() => {
    const linked = linkedId ? rows?.find((row) => latest.current.idOf(row) === linkedId) : undefined;
    if (!linked) return;
    latest.current.open(linked);
    setSearchParams(
      (params) => {
        params.delete(param);
        return params;
      },
      { replace: true },
    );
  }, [linkedId, rows, param, setSearchParams]);
}
