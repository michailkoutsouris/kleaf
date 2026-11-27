import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../lib/geo";
import { bookingHandlers } from "./bookings";
import { rentalAgreementHandlers } from "./rentalAgreements";
import { repairOrderHandlers } from "./repairOrders";
import { vehicleSalesListingHandlers } from "./vehicleSalesListings";
import { vehicleHandlers } from "./vehicles";
import type { RpcCtx, RpcHandler } from "./types";
import { addDays, dateInTimeZone, sessionTimeZone, startOfDayInTimeZone } from "../lib/zonedDateTime";

// Handlers this page-data layer composes (no registry import → no cycle).
// Customers, suppliers, settings, the catalog, inventory, purchase orders and
// customer sales moved to the business file (ADR-0002), so their reads here
// only work again once this module is ported too. The products & services
// page's read moved with the catalog (routes/catalog.ts), the procurement
// page's and the Expenses tab's with purchase orders (routes/purchaseOrders.ts),
// the Sales page's with customer sales (routes/customerSales.ts), the Register
// Closure page's with register closures (routes/registerClosures.ts), the
// dashboard's to routes/dashboard.ts.
const HANDLERS: Record<string, RpcHandler> = {
  ...vehicleHandlers,
  ...repairOrderHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...bookingHandlers,
};

const run = <T>(ctx: RpcCtx, name: string, args: Record<string, unknown> = {}): Promise<T> =>
  HANDLERS[name]({ ...ctx, args }) as Promise<T>;

// ── helpers ─────────────────────────────────────────────────────────────────
const numberOrZero = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const roundMoney = (v: number) => Math.round(numberOrZero(v) * 100) / 100;
const opt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// Lenient phone normalization (parity with src/shared toCompatiblePhone): prefer
// E.164, else fall back to the trimmed value, dropping prefix-only/empty.
function toCompatiblePhone(value: unknown, ctx: PhoneContext = {}): string | undefined {
  const raw = value == null ? undefined : String(value);
  const normalized = normalizePhoneToE164(raw, ctx);
  if (normalized) return normalized;
  const next = (raw ?? "").trim();
  if (!next || isPhonePrefixOnly(next, ctx)) return undefined;
  return next;
}

/** A customer row in the snake_case shape the pages read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapCustomer(row: any) {
  return {
    id: row.publicId, store_id: 0, customer_type: row.customerType ?? "individual", full_name: row.fullName,
    avatar_url: row.avatarUrl ?? null, company_name: row.companyName ?? null, tax_id: row.taxId ?? null,
    tax_office: row.taxOffice ?? null, email: row.email ?? null, phone: toCompatiblePhone(row.phone, { country: row.country, countryCode: row.countryCode }) ?? null,
    address: row.address ?? null, city: row.city ?? null, postal_code: row.postalCode ?? null, country: row.country ?? "GRC",
    customer_since: row.customerSince ?? new Date(row.createdAt).toISOString(), last_purchase_date: row.lastPurchaseDate ?? null,
    total_purchases: Number(row.totalPurchases ?? 0), total_visits: Number(row.totalVisits ?? 0),
    average_purchase_value: Number(row.averagePurchaseValue ?? 0), customer_segment: row.customerSegment ?? "new",
    preferred_contact_method: row.preferredContactMethod ?? "email", marketing_consent: Boolean(row.marketingConsent),
    notes: row.notes ?? null, is_active: row.isActive !== false, created_at: new Date(row.createdAt).toISOString(),
    updated_at: new Date(row.updatedAt ?? row.createdAt).toISOString(), created_by: 0, version: 1,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateCustomerServiceMetrics = (stats: any) => ({
  totalCustomers: numberOrZero(stats?.total_customers), newThisMonth: numberOrZero(stats?.new_this_month),
  vipCustomers: numberOrZero(stats?.vip_customers), avgPurchaseValue: roundMoney(numberOrZero(stats?.avg_purchase_value)),
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calculateAccommodationMetrics = (bookings: any[]) => ({
  totalBookings: bookings.length,
  confirmedBookings: bookings.filter((b) => (b.bookingStatus ?? "confirmed") === "confirmed").length,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calculateVehiclesMetrics(a: { vehicles: any[]; repairOrders: any[]; appointments: any[]; listings: any[]; rentals: any[] }, timeZone: string) {
  // This week, Sunday to Sunday, from midnight to midnight in the business time zone.
  const today = dateInTimeZone(timeZone);
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const startOfWeek = new Date(startOfDayInTimeZone(sunday, timeZone));
  const endOfWeek = new Date(startOfDayInTimeZone(addDays(sunday, 7), timeZone));
  const openStatuses = new Set(["draft", "estimate", "approved", "in_progress", "awaiting_parts"]);
  return {
    totalVehicles: a.vehicles.length,
    customerVehicles: a.vehicles.filter((v) => v.ownership === "customer").length,
    dealerStock: a.vehicles.filter((v) => v.ownership === "dealer_stock").length,
    rentalFleet: a.vehicles.filter((v) => v.ownership === "rental_fleet").length,
    openRepairOrders: a.repairOrders.filter((o) => openStatuses.has(o.status ?? "")).length,
    upcomingThisWeek: a.appointments.filter((ap) => {
      if (ap.source === "closure") return false;
      if (!ap.scheduledStart) return false;
      const ts = new Date(ap.scheduledStart).getTime();
      return ts >= startOfWeek.getTime() && ts < endOfWeek.getTime() && ap.status !== "cancelled" && ap.status !== "completed";
    }).length,
    listingsAvailable: a.listings.filter((l) => l.listingStatus === "available").length,
    activeRentals: a.rentals.filter((r) => r.agreementStatus === "active" || r.agreementStatus === "overdue").length,
  };
}

// ── handlers ─────────────────────────────────────────────────────────────────
const getCustomerServicePageData: RpcHandler = async (ctx) => {
  const stats = await run(ctx, "customers.getCustomerStats");
  return { customers: [], stats, metrics: calculateCustomerServiceMetrics(stats) };
};

const getPersonnelPageData: RpcHandler = async () => ({ personnel: [], metrics: calculatePersonnelMetricsEmpty() });
const calculatePersonnelMetricsEmpty = () => ({ totalPersonnel: 0, activePersonnel: 0, onLeavePersonnel: 0, contractorPersonnel: 0, departments: 0, contractsEndingSoon: 0 });

const getInventoryPageData: RpcHandler = async () => ({
  items: [], categories: [],
  metrics: { totalItems: 0, activeItems: 0, lowStockItems: 0, outOfStockItems: 0, inventoryValue: 0 },
});

const getVehiclesPageData: RpcHandler = async (ctx) => {
  const [vehicles, repairOrders, appointments, listings, rentals, customers, productsServices, inventoryItems] = await Promise.all([
    run<unknown[]>(ctx, "vehicles.listVehicles"),
    run<unknown[]>(ctx, "repairOrders.listRepairOrders"),
    run<unknown[]>(ctx, "serviceAppointments.listServiceAppointments"),
    run<unknown[]>(ctx, "vehicleSalesListings.listVehicleSalesListings"),
    run<unknown[]>(ctx, "rentalAgreements.listRentalAgreements"),
    run<unknown[]>(ctx, "customers.listCustomers"),
    run<unknown[]>(ctx, "catalog.listCatalogItems"),
    run<unknown[]>(ctx, "inventory.listInventoryItems"),
  ]);
  return {
    vehicles, repairOrders, appointments, listings, rentals,
    customers: customers.map(mapCustomer), productsServices, inventoryItems,
    metrics: calculateVehiclesMetrics({ vehicles, repairOrders, appointments, listings, rentals }, sessionTimeZone(ctx.session)),
  };
};

const getAccommodationPageData: RpcHandler = async (ctx) => {
  const bookings = await run<unknown[]>(ctx, "bookings.listBookings");
  return { bookings, metrics: calculateAccommodationMetrics(bookings) };
};

export const pageDataHandlers: Record<string, RpcHandler> = {
  "pageData.getCustomerServicePageData": getCustomerServicePageData,
  "pageData.getPersonnelPageData": getPersonnelPageData,
  "pageData.getInventoryPageData": getInventoryPageData,
  "pageData.getVehiclesPageData": getVehiclesPageData,
  "pageData.getAccommodationPageData": getAccommodationPageData,
};
