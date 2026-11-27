import { isPhonePrefixOnly, normalizePhoneToE164, type PhoneContext } from "../lib/geo";
import type { RpcCtx, RpcHandler } from "./types";

// Handlers this page-data layer composes (no registry import → no cycle).
// Customers, suppliers, settings, the catalog, inventory, purchase orders and
// customer sales moved to the business file (ADR-0002), so their reads here
// only work again once this module is ported too. The products & services
// page's read moved with the catalog (routes/catalog.ts), the procurement
// page's and the Expenses tab's with purchase orders (routes/purchaseOrders.ts),
// the Sales page's with customer sales (routes/customerSales.ts), the Register
// Closure page's with register closures (routes/registerClosures.ts), the
// Vehicles page's with vehicles (routes/vehicles.ts), the accommodation page's
// with bookings (routes/bookings.ts), the dashboard's to routes/dashboard.ts.
const HANDLERS: Record<string, RpcHandler> = {};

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
    tax_office: row.taxOffice ?? null, tax_group_id: row.taxGroupId ?? null, email: row.email ?? null, phone: toCompatiblePhone(row.phone, { country: row.country, countryCode: row.countryCode }) ?? null,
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

export const pageDataHandlers: Record<string, RpcHandler> = {
  "pageData.getCustomerServicePageData": getCustomerServicePageData,
  "pageData.getPersonnelPageData": getPersonnelPageData,
  "pageData.getInventoryPageData": getInventoryPageData,
};
