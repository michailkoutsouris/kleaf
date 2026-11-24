// Plan entitlements for an organization. The single source of truth for what a
// plan includes (seats, orgs, credits, features). Resolved by a fresh, uncached
// Neon read (like fetchRoleForOrg in session.ts) so plan changes take effect
// immediately, not after the 5-minute session-cookie cache.
//
// DORMANT until BILLING_ENABLED === "true": while unset/false every org resolves
// to UNLIMITED, so no seat/org/feature gate ever fires and B.R.O. keeps its
// legacy daily token cap. This is the switch that lets billing ship to prod
// without changing behavior until it's armed.
import type { Env } from "../types";
import { getSql } from "../db/client";
import { HttpError } from "../session";

export type Feature =
  | "reportBuilder"
  | "myData"
  | "accountingExport"
  | "multiOrg"
  | "bulkIngest"
  | "sso";

const ALL_FEATURES: Feature[] = [
  "reportBuilder",
  "myData",
  "accountingExport",
  "multiOrg",
  "bulkIngest",
  "sso",
];

const featureSet = (enabled: Feature[]): Record<Feature, boolean> =>
  ALL_FEATURES.reduce(
    (acc, f) => {
      acc[f] = enabled.includes(f);
      return acc;
    },
    {} as Record<Feature, boolean>,
  );

export interface Entitlements {
  plan: string;
  status: string;
  seats: number; // Infinity = unlimited
  orgs: number; // Infinity = unlimited
  creditAllowance: number; // credits/period; Infinity = unlimited
  features: Record<Feature, boolean>;
  periodEnd: number | null;
  isActive: boolean;
  billingPeriod: "monthly" | "annual" | null;
  hasBillingPortal: boolean;
  bootstrapCompSeed?: boolean;
}

interface PlanDef {
  seatLimit: number;
  orgLimit: number;
  creditAllowance: number; // credits/period
  features: Feature[];
  priceCents: number;
}

// Customer-facing catalog (Greek-SMB pricing). These numbers must match the
// Polar products created in Phase 1; confirm final values before that.
export const PLAN_CATALOG: Record<string, PlanDef> = {
  free: { seatLimit: 2, orgLimit: 1, creditAllowance: 100, features: [], priceCents: 0 },
  starter: { seatLimit: 3, orgLimit: 1, creditAllowance: 600, features: [], priceCents: 2500 },
  growth: {
    seatLimit: 10,
    orgLimit: 1,
    creditAllowance: 2500,
    features: ["reportBuilder", "myData", "accountingExport"],
    priceCents: 6900,
  },
  business: {
    seatLimit: 25,
    orgLimit: 3,
    creditAllowance: 7000,
    features: ["reportBuilder", "myData", "accountingExport", "multiOrg", "bulkIngest", "sso"],
    priceCents: 17900,
  },
};

export const DEFAULT_PLAN = "free";

// Every org is unlimited while billing is dormant.
const UNLIMITED: Entitlements = {
  plan: "unlimited",
  status: "active",
  seats: Infinity,
  orgs: Infinity,
  creditAllowance: Infinity,
  features: featureSet(ALL_FEATURES),
  periodEnd: null,
  isActive: true,
  billingPeriod: null,
  hasBillingPortal: false,
};

export const billingEnabled = (env: Env): boolean => env.BILLING_ENABLED === "true";

const inferBillingPeriod = (
  currentPeriodStart: number | null,
  currentPeriodEnd: number | null,
): "monthly" | "annual" | null => {
  if (!currentPeriodStart || !currentPeriodEnd) return null;
  const days = (currentPeriodEnd - currentPeriodStart) / (24 * 60 * 60 * 1000);
  return days > 60 ? "annual" : "monthly";
};

function fromPlan(
  planKey: string,
  status: string,
  currentPeriodStart: number | null,
  periodEnd: number | null,
  hasBillingPortal = false,
): Entitlements {
  const def = PLAN_CATALOG[planKey] ?? PLAN_CATALOG[DEFAULT_PLAN];
  return {
    plan: planKey,
    status,
    seats: def.seatLimit,
    orgs: def.orgLimit,
    creditAllowance: def.creditAllowance,
    features: featureSet(def.features),
    periodEnd,
    isActive: status === "active" || status === "trialing",
    billingPeriod: inferBillingPeriod(currentPeriodStart, periodEnd) ?? "monthly",
    hasBillingPortal,
  };
}

/**
 * Resolve an org's effective entitlements. Free for orgs without a subscription
 * row; a lapsed trial also resolves to Free; `isCustom` (enterprise) rows have
 * their explicit overrides win over the catalog.
 */
export async function resolveEntitlements(
  env: Env,
  organizationId: string,
): Promise<Entitlements> {
  if (!billingEnabled(env)) return UNLIMITED;

  const sql = getSql(env);
  const rows = (await sql`
    SELECT plan, status, is_custom, seat_limit, org_limit, credit_allowance,
           features, price_cents, trial_ends_at, current_period_start,
           current_period_end, polar_customer_id, polar_subscription_id
    FROM org_subscriptions
    WHERE organization_id = ${organizationId}
    LIMIT 1
  `) as Array<{
    plan: string;
    status: string;
    is_custom: boolean | null;
    seat_limit: number | null;
    org_limit: number | null;
    credit_allowance: number | null;
    features: Record<string, boolean> | null;
    price_cents: number | null;
    trial_ends_at: number | null;
    current_period_start: number | null;
    current_period_end: number | null;
    polar_customer_id: string | null;
    polar_subscription_id: string | null;
  }>;

  const row = rows[0];
  if (!row) return fromPlan(DEFAULT_PLAN, "active", null, null);

  let planKey = row.plan;
  let status = row.status;
  const isBootstrapCompSeed =
    row.is_custom === true &&
    row.plan === "business" &&
    row.status === "active" &&
    row.seat_limit === 999 &&
    row.org_limit === 99 &&
    row.credit_allowance === 100_000 &&
    row.price_cents === 0 &&
    !row.polar_customer_id &&
    !row.polar_subscription_id;
  // A lapsed trial drops to Free until the org subscribes.
  if (status === "trialing" && row.trial_ends_at && Date.now() > row.trial_ends_at) {
    planKey = DEFAULT_PLAN;
    status = "active";
  }
  // Polar emits subscription.revoked after a scheduled cancellation reaches its
  // period end. A canceled row must never retain paid seats, features, or credit
  // allowance just because its historical plan is still stored on the row.
  if (status === "canceled") {
    planKey = DEFAULT_PLAN;
  }

  const base = fromPlan(
    planKey,
    status,
    status === "canceled" ? null : row.current_period_start ?? null,
    status === "canceled" ? null : row.current_period_end ?? null,
    Boolean(row.polar_customer_id || row.polar_subscription_id),
  );
  if (!row.is_custom || isBootstrapCompSeed || status === "canceled") {
    return isBootstrapCompSeed ? { ...base, bootstrapCompSeed: true } : base;
  }

  // Enterprise / custom: explicit overrides win.
  const overrides = row.features;
  return {
    ...base,
    seats: row.seat_limit ?? base.seats,
    orgs: row.org_limit ?? base.orgs,
    creditAllowance: row.credit_allowance ?? base.creditAllowance,
    features: overrides
      ? featureSet(ALL_FEATURES.filter((f) => overrides[f]))
      : base.features,
  };
}

/**
 * Gate a premium handler on a plan feature. No-op while billing is dormant
 * (UNLIMITED grants every feature). Throws 402 → the client renders a paywall.
 */
export async function requireFeature(
  env: Env,
  organizationId: string,
  feature: Feature,
): Promise<void> {
  const ent = await resolveEntitlements(env, organizationId);
  if (!ent.features[feature]) {
    throw new HttpError(402, "This feature isn't included in your plan. Upgrade to unlock it.");
  }
}
