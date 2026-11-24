// Billing domain — Polar.sh webhook + RPC handlers. The webhook is the money
// source of truth: it drives org_subscriptions + the credit ledger. Everything
// here is inert while dormant (BILLING_ENABLED unset → entitlements UNLIMITED,
// no gate fires) and degrades to 503 when Polar isn't configured.
import { Hono } from "hono";
import type { Pool } from "@neondatabase/serverless";
import type { Env } from "../types";
import type { RpcHandler } from "./types";
import { createPool, getSql } from "../db/client";
import { HttpError } from "../session";
import { MANAGE_ROLES } from "../lib/access";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  markExternalEffectUnknown,
  releaseInboundEffect,
} from "../lib/external-effect";
import { isRpcError } from "../lib/rpc-error";
import { creditLedger } from "../db/schema";
import { desc, eq } from "drizzle-orm";
import { PLAN_CATALOG, billingEnabled, resolveEntitlements } from "../lib/entitlements";
import {
  addTopup,
  creditStatus,
  ensureFreeAllowance,
  FREE_CREDIT_PERIOD_MS,
  grantAllowance,
} from "../lib/credits";
import {
  cancelSubscription,
  createCheckout,
  createPortalSession,
  isTopupProduct,
  polarConfigured,
  productToPlan,
  verifyPolarSignature,
} from "../lib/polar";

type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

// Top-up product grants this many credits per purchase (matches the €12 / 1,000
// pack in the plan). Kept here until add-on packs are configurable.
const TOPUP_CREDITS = 1000;

// ── webhook event → effect ──────────────────────────────────────────────────
const toMs = (v: unknown): number | null => {
  if (!v) return null;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : null;
};

// Map a Polar object back to our org: metadata we set on checkout, else the
// linked customer's external id (= organizationId). The raw webhook body is
// snake_case (we JSON.parse it directly, no SDK deserializer), so read both the
// snake_case wire keys and the SDK camelCase aliases.
function resolveOrg(data: Record<string, any>): string | null {
  return (
    data?.metadata?.organizationId ??
    data?.customer?.external_id ??
    data?.customer?.externalId ??
    data?.customer_external_id ??
    data?.customerExternalId ??
    null
  );
}

// Product id across payload shapes (snake_case wire, camelCase alias, nested obj).
const productIdOf = (data: Record<string, any>): string | undefined =>
  data?.product_id ?? data?.productId ?? data?.product?.id;

async function upsertSubscription(
  env: Env,
  s: {
    organizationId: string;
    plan: string;
    status: string;
    polarSubscriptionId?: string;
    polarCustomerId?: string;
    currentPeriodStart?: number | null;
    currentPeriodEnd?: number | null;
    cancelAtPeriodEnd?: boolean;
  },
): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  await sql`
    INSERT INTO org_subscriptions
      (id, organization_id, created_at, updated_at, plan, status,
       polar_subscription_id, polar_customer_id,
       current_period_start, current_period_end, cancel_at_period_end)
    VALUES (${crypto.randomUUID()}, ${s.organizationId}, ${now}, ${now}, ${s.plan}, ${s.status},
       ${s.polarSubscriptionId ?? null}, ${s.polarCustomerId ?? null},
       ${s.currentPeriodStart ?? null}, ${s.currentPeriodEnd ?? null}, ${s.cancelAtPeriodEnd ?? false})
    ON CONFLICT (organization_id) DO UPDATE SET
      plan = ${s.plan}, status = ${s.status}, updated_at = ${now},
      polar_subscription_id = COALESCE(${s.polarSubscriptionId ?? null}, org_subscriptions.polar_subscription_id),
      polar_customer_id = COALESCE(${s.polarCustomerId ?? null}, org_subscriptions.polar_customer_id),
      current_period_start = ${s.currentPeriodStart ?? null},
      current_period_end = ${s.currentPeriodEnd ?? null},
      cancel_at_period_end = ${s.cancelAtPeriodEnd ?? false}
  `;
}

async function patchSubscription(
  env: Env,
  polarSubscriptionId: string,
  fields: { status?: string; cancelAtPeriodEnd?: boolean },
): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  if (fields.status !== undefined) {
    await sql`UPDATE org_subscriptions SET status = ${fields.status}, updated_at = ${now}
              WHERE polar_subscription_id = ${polarSubscriptionId}`;
  }
  if (fields.cancelAtPeriodEnd !== undefined) {
    await sql`UPDATE org_subscriptions SET cancel_at_period_end = ${fields.cancelAtPeriodEnd}, updated_at = ${now}
              WHERE polar_subscription_id = ${polarSubscriptionId}`;
  }
}

export async function handlePolarEvent(
  env: Env,
  type: string,
  data: Record<string, any>,
): Promise<void> {
  switch (type) {
    case "subscription.created":
    case "subscription.active":
    case "subscription.updated": {
      const orgId = resolveOrg(data);
      const plan = productToPlan(env, productIdOf(data));
      if (!orgId || !plan) return; // unmapped org/product — ignore safely
      const periodStart = toMs(data.current_period_start ?? data.currentPeriodStart);
      const periodEnd = toMs(data.current_period_end ?? data.currentPeriodEnd);
      // Decide whether to (re)set the period allowance from the GRANT's OWN marker
      // — credit_balances.period_end, which grantAllowance writes on success — NOT
      // org_subscriptions.current_period_start, which the upsert below overwrites.
      // Reading the mutated subscription column would make a failed grant
      // un-retryable (the retry would read the already-advanced period and skip the
      // grant, leaving the org on a drained allowance for the whole paid period).
      // First activation (no balance row) and a genuinely advanced period grant; an
      // in-period subscription.updated (same period_end) does NOT, so it can't
      // refund mid-period consumption. (A mid-period plan upgrade's larger credit
      // allowance applies at the next period rollover — features/seats upgrade
      // immediately via resolveEntitlements.)
      const balRows = (await getSql(env)`
        SELECT period_end AS pe FROM credit_balances WHERE organization_id = ${orgId} LIMIT 1
      `) as Array<{ pe: number | string | null }>;
      // period_end is a bigint → the Neon HTTP driver returns it as a string;
      // coerce before comparing to the incoming (number) period end, else the
      // comparison is always unequal and every in-period update would refill.
      const storedPeriodEnd =
        balRows.length === 0 ? undefined : balRows[0].pe == null ? null : Number(balRows[0].pe);
      const isNewPeriod = storedPeriodEnd === undefined || storedPeriodEnd !== periodEnd;
      await upsertSubscription(env, {
        organizationId: orgId,
        plan,
        status: data.status ?? "active",
        polarSubscriptionId: data.id,
        polarCustomerId: data.customer_id ?? data.customerId,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: Boolean(data.cancel_at_period_end ?? data.cancelAtPeriodEnd),
      });
      if (isNewPeriod) {
        await grantAllowance(env, orgId, PLAN_CATALOG[plan]?.creditAllowance ?? 0, periodEnd);
      }
      break;
    }
    case "subscription.canceled":
      if (data.id) await patchSubscription(env, data.id, { cancelAtPeriodEnd: true });
      break;
    case "subscription.uncanceled":
      if (data.id) await patchSubscription(env, data.id, { cancelAtPeriodEnd: false });
      break;
    case "subscription.revoked":
      if (data.id) {
        await patchSubscription(env, data.id, { status: "canceled", cancelAtPeriodEnd: false });
        const rows = (await getSql(env)`
          SELECT organization_id FROM org_subscriptions WHERE polar_subscription_id = ${data.id} LIMIT 1
        `) as Array<{ organization_id: string }>;
        if (rows[0]?.organization_id) {
          await grantAllowance(
            env,
            rows[0].organization_id,
            PLAN_CATALOG.free.creditAllowance,
            Date.now() + FREE_CREDIT_PERIOD_MS,
          );
        }
      }
      break;
    case "order.paid": {
      // Only top-up orders add credits here; subscription renewals reset the
      // allowance via the subscription.* events above.
      const orgId = resolveOrg(data);
      if (orgId && isTopupProduct(env, productIdOf(data))) {
        await addTopup(env, orgId, TOPUP_CREDITS, `order:${data.id}`);
      }
      break;
    }
    default:
      break; // other events ignored for now
  }
}

async function resolvePolarWebhookOrganization(
  env: Env,
  data: Record<string, any>,
): Promise<string | null> {
  const direct = resolveOrg(data);
  if (direct) return direct;
  const subscriptionId = typeof data.id === "string" ? data.id : null;
  if (!subscriptionId) return null;
  const rows = (await getSql(env)`
    SELECT organization_id
    FROM org_subscriptions
    WHERE polar_subscription_id = ${subscriptionId}
    LIMIT 1
  `) as Array<{ organization_id: string }>;
  return rows[0]?.organization_id ?? null;
}

// ── webhook route ───────────────────────────────────────────────────────────
export function registerBillingRoutes(app: App) {
  app.post("/api/billing/webhook", async (c) => {
    if (!c.env.POLAR_WEBHOOK_SECRET) return c.json({ error: "Billing not configured" }, 503);
    const raw = await c.req.text();
    const valid = await verifyPolarSignature(c.env.POLAR_WEBHOOK_SECRET, c.req.raw.headers, raw);
    if (!valid) return c.json({ error: "Invalid signature" }, 401);

    let event: { type?: string; data?: Record<string, any> };
    try {
      event = JSON.parse(raw);
    } catch {
      return c.json({ error: "Bad payload" }, 400);
    }

    const eventId = c.req.raw.headers.get("webhook-id");
    if (!eventId) return c.json({ error: "Missing webhook delivery id" }, 400);
    const sql = getSql(c.env);
    // Idempotency keyed on PROCESSED, not row existence: record the event (or read
    // its existing row) and only skip if it already processed successfully. A row
    // left unprocessed by an earlier transient failure is re-run on Polar's retry.
    const rows = (await sql`
      INSERT INTO polar_events (id, event_id, event_type, payload, received_at)
      VALUES (${crypto.randomUUID()}, ${eventId}, ${event.type ?? "unknown"}, ${raw}::jsonb, ${Date.now()})
      ON CONFLICT (event_id) DO UPDATE SET event_type = EXCLUDED.event_type
      RETURNING processed
    `) as Array<{ processed: boolean | null }>;
    if (rows[0]?.processed) return c.json({ ok: true, deduped: true });

    const organizationId = await resolvePolarWebhookOrganization(
      c.env,
      event.data ?? {},
    );
    // Unknown/unmapped events have no business effect. Keep the signed delivery
    // receipt, mark it processed, and do not invent a coordination scope.
    if (!organizationId) {
      await sql`UPDATE polar_events SET processed = true WHERE event_id = ${eventId}`;
      return c.json({ ok: true, ignored: true });
    }

    let claim;
    try {
      claim = await beginExternalEffect({
        pool: c.get("pool"),
        scopeType: "organization",
        scopeId: organizationId,
        operation: `billing.webhook.${event.type ?? "unknown"}`,
        provider: "polar-webhook",
        clientMutationId: eventId,
        providerIdempotencyKey: `polar-webhook:${eventId}`,
        request: { eventId, eventType: event.type ?? "unknown", raw },
      });
    } catch (error) {
      if (isRpcError(error) && error.code === "EXTERNAL_EFFECT_IN_PROGRESS") {
        return c.json({ error: "Delivery already in progress" }, 409);
      }
      throw error;
    }
    if (claim.kind === "confirmed") {
      await sql`UPDATE polar_events SET processed = true WHERE event_id = ${eventId}`;
      return c.json({ ok: true, deduped: true });
    }

    try {
      await handlePolarEvent(c.env, event.type ?? "", event.data ?? {});
      await confirmExternalEffect({
        pool: c.get("pool"),
        claim,
        providerRequestId: eventId,
      });
      // The durable intent is confirmed before the compatibility receipt. If
      // this update fails, the retry observes the confirmed intent, skips all
      // domain effects, and repairs polar_events.processed.
      await sql`UPDATE polar_events SET processed = true WHERE event_id = ${eventId}`;
    } catch (err) {
      await releaseInboundEffect({
        pool: c.get("pool"),
        claim,
        errorCode: "POLAR_WEBHOOK_LOCAL_FAILURE",
      }).catch((releaseError) => {
        console.error("[billing webhook] failed to release delivery claim", releaseError);
      });
      console.error("[billing webhook]", event.type, err);
      return c.json({ error: "Handler failed" }, 500); // Polar retries → reprocessed
    }
    return c.json({ ok: true });
  });
}

// ── RPC handlers ────────────────────────────────────────────────────────────
const requireBillingManager = (role: string) => {
  if (!MANAGE_ROLES.has(role)) throw new HttpError(403, "Only owners and admins can manage billing.");
};

const successUrl = (env: Env) =>
  `${env.FRONTEND_URL || env.BETTER_AUTH_URL}/settings/billing?checkout=success`;

const getEntitlements: RpcHandler = async ({ env, session }) => {
  const ent = await resolveEntitlements(env, session.organizationId);
  const rows = (await getSql(env)`
    SELECT count(*)::int AS seats_used
    FROM "member"
    WHERE "organizationId" = ${session.organizationId}
  `) as Array<{ seats_used: number }>;
  return {
    ...ent,
    seatsUsed: rows[0]?.seats_used ?? 0,
  };
};

const getCreditMeter: RpcHandler = async ({ env, session }) => {
  const ent = await resolveEntitlements(env, session.organizationId);
  if (!billingEnabled(env)) {
    return {
      plan: ent.plan,
      allowance: null,
      topupRemaining: 0,
      remaining: null,
      periodEnd: null,
      paused: false,
    };
  }
  if (ent.plan === "free") await ensureFreeAllowance(env, session.organizationId);
  const { remaining, topup, periodEnd, hasRow } = await creditStatus(env, session.organizationId);
  const allowance = Number.isFinite(ent.creditAllowance) ? ent.creditAllowance : null;
  const displayRemaining =
    ent.bootstrapCompSeed && allowance != null ? Math.min(remaining, allowance) : remaining;
  // Distinguish a drained org (row present, 0 remaining ⇒ paused) from a fresh
  // one (no row yet ⇒ show the plan allowance, not paused).
  return {
    plan: ent.plan,
    allowance,
    topupRemaining: hasRow ? topup : 0,
    remaining: hasRow ? displayRemaining : allowance,
    periodEnd: periodEnd ?? ent.periodEnd,
    paused: hasRow && remaining <= 0,
  };
};

const listLedger: RpcHandler = async ({ db, session, args }) => {
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);
  return db
    .select()
    .from(creditLedger)
    .where(eq(creditLedger.organizationId, session.organizationId))
    .orderBy(desc(creditLedger.createdAt))
    .limit(limit);
};

type BillingPeriod = "monthly" | "annual";

function requireClientMutationId(args: Record<string, unknown>) {
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  if (!clientMutationId) throw new HttpError(400, "clientMutationId is required");
  return clientMutationId;
}

const PLAN_PRODUCT: Record<string, Record<BillingPeriod, (env: Env) => string | undefined>> = {
  starter: {
    monthly: (env) => env.POLAR_PRODUCT_STARTER,
    annual: (env) => env.POLAR_PRODUCT_STARTER_ANNUAL,
  },
  growth: {
    monthly: (env) => env.POLAR_PRODUCT_GROWTH,
    annual: (env) => env.POLAR_PRODUCT_GROWTH_ANNUAL,
  },
  business: {
    monthly: (env) => env.POLAR_PRODUCT_BUSINESS,
    annual: (env) => env.POLAR_PRODUCT_BUSINESS_ANNUAL,
  },
};

export function checkoutProductForPlan(
  env: Env,
  plan: string,
  billingPeriod: BillingPeriod,
): string | undefined {
  return PLAN_PRODUCT[plan]?.[billingPeriod]?.(env);
}

const createCheckoutHandler: RpcHandler = async ({ env, session, args, pool }) => {
  requireBillingManager(session.role);
  const clientMutationId = requireClientMutationId(args);
  if (!polarConfigured(env)) throw new HttpError(503, "Billing isn't available yet.");
  const billingPeriod = args.billingPeriod === "annual" ? "annual" : "monthly";
  const productId = checkoutProductForPlan(env, String(args.plan), billingPeriod);
  if (!productId) {
    throw new HttpError(
      503,
      billingPeriod === "annual"
        ? "Annual checkout isn't available for this plan yet."
        : "This plan isn't available for checkout yet.",
    );
  }
  const activePool = pool ?? createPool(env);
  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: session.organizationId,
    operation: "billing.createCheckout",
    provider: "polar",
    clientMutationId,
    providerIdempotencyKey: `polar-checkout:${session.organizationId}:${clientMutationId}`,
    request: { plan: String(args.plan), billingPeriod, productId },
    actorUserId: session.userId,
  });
  if (claim.kind === "confirmed") {
    if (!claim.intent.providerResultId) {
      throw new HttpError(409, "The checkout requires provider reconciliation");
    }
    return { url: claim.intent.providerResultId };
  }
  let url: string;
  try {
    url = await createCheckout(env, {
      organizationId: session.organizationId,
      productId,
      successUrl: successUrl(env),
      customerEmail: session.user.email,
    });
  } catch (error) {
    await markExternalEffectUnknown({
      pool: activePool,
      claim,
      errorCode: externalErrorCode(error, "POLAR_CHECKOUT"),
    });
    throw externalOutcomeUnknown(claim, error);
  }
  await confirmExternalEffect({
    pool: activePool,
    claim,
    providerResultId: url,
  });
  return { url };
};

const createPortalSessionHandler: RpcHandler = async ({ env, session, args, pool }) => {
  requireBillingManager(session.role);
  const clientMutationId = requireClientMutationId(args);
  if (!polarConfigured(env)) throw new HttpError(503, "Billing isn't available yet.");
  const activePool = pool ?? createPool(env);
  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: session.organizationId,
    operation: "billing.createPortalSession",
    provider: "polar",
    clientMutationId,
    providerIdempotencyKey: `polar-portal:${session.organizationId}:${clientMutationId}`,
    request: { organizationId: session.organizationId },
    actorUserId: session.userId,
  });
  if (claim.kind === "confirmed") {
    if (!claim.intent.providerResultId) {
      throw new HttpError(409, "The portal session requires provider reconciliation");
    }
    return { url: claim.intent.providerResultId };
  }
  let url: string;
  try {
    url = await createPortalSession(env, session.organizationId);
  } catch (error) {
    await markExternalEffectUnknown({
      pool: activePool,
      claim,
      errorCode: externalErrorCode(error, "POLAR_PORTAL"),
    });
    throw externalOutcomeUnknown(claim, error);
  }
  await confirmExternalEffect({
    pool: activePool,
    claim,
    providerResultId: url,
  });
  return { url };
};

const cancelSubscriptionHandler: RpcHandler = async ({ env, session, args, pool }) => {
  requireBillingManager(session.role);
  const clientMutationId = requireClientMutationId(args);
  if (!billingEnabled(env)) throw new HttpError(503, "Billing isn't enabled yet.");
  const mode = args.mode === "immediate" ? "immediate" : "period_end";
  const sql = getSql(env);
  const rows = (await sql`
    SELECT plan, status, polar_subscription_id, polar_customer_id, current_period_end
    FROM org_subscriptions
    WHERE organization_id = ${session.organizationId}
    LIMIT 1
  `) as Array<{
    plan: string;
    status: string;
    polar_subscription_id: string | null;
    polar_customer_id: string | null;
    current_period_end: number | null;
  }>;
  const row = rows[0];
  if (!row || row.plan === "free" || row.status === "canceled") {
    return { ok: true, plan: "free", status: "active", cancelAtPeriodEnd: false };
  }

  if (row.polar_subscription_id) {
    if (!polarConfigured(env)) throw new HttpError(503, "Billing isn't available yet.");
    const activePool = pool ?? createPool(env);
    const claim = await beginExternalEffect({
      pool: activePool,
      scopeType: "organization",
      scopeId: session.organizationId,
      operation: "billing.cancelSubscription",
      provider: "polar",
      clientMutationId,
      providerIdempotencyKey: `polar-cancel:${row.polar_subscription_id}:${mode}`,
      request: { subscriptionId: row.polar_subscription_id, mode },
      actorUserId: session.userId,
    });
    if (claim.kind === "execute") {
      try {
        await cancelSubscription(env, row.polar_subscription_id, mode);
      } catch (error) {
        await markExternalEffectUnknown({
          pool: activePool,
          claim,
          errorCode: externalErrorCode(error, "POLAR_CANCEL"),
        });
        throw externalOutcomeUnknown(claim, error);
      }
      await confirmExternalEffect({ pool: activePool, claim });
    }
  } else if (row.polar_customer_id) {
    throw new HttpError(409, "Subscription management is not available for this organization yet.");
  }

  const now = Date.now();
  if (mode === "period_end" && row.polar_subscription_id) {
    await sql`
      UPDATE org_subscriptions
      SET cancel_at_period_end = true,
          updated_at = ${now}
      WHERE organization_id = ${session.organizationId}
    `;
    return {
      ok: true,
      plan: row.plan,
      status: row.status,
      cancelAtPeriodEnd: true,
      periodEnd: row.current_period_end ?? null,
    };
  }

  await sql`
    UPDATE org_subscriptions
    SET plan = 'free',
        status = 'active',
        is_custom = false,
        seat_limit = null,
        org_limit = null,
        credit_allowance = null,
        features = null,
        price_cents = null,
        polar_subscription_id = null,
        current_period_start = null,
        current_period_end = null,
        cancel_at_period_end = false,
        updated_at = ${now}
    WHERE organization_id = ${session.organizationId}
  `;
  await grantAllowance(
    env,
    session.organizationId,
    PLAN_CATALOG.free.creditAllowance,
    Date.now() + FREE_CREDIT_PERIOD_MS,
  );
  return { ok: true, plan: "free", status: "active", cancelAtPeriodEnd: false };
};

const createTopUpHandler: RpcHandler = async ({ env, session, args, pool }) => {
  requireBillingManager(session.role);
  const clientMutationId = requireClientMutationId(args);
  if (!polarConfigured(env) || !env.POLAR_PRODUCT_TOPUP)
    throw new HttpError(503, "Top-ups aren't available yet.");
  const activePool = pool ?? createPool(env);
  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: session.organizationId,
    operation: "billing.createTopUp",
    provider: "polar",
    clientMutationId,
    providerIdempotencyKey: `polar-topup:${session.organizationId}:${clientMutationId}`,
    request: { productId: env.POLAR_PRODUCT_TOPUP },
    actorUserId: session.userId,
  });
  if (claim.kind === "confirmed") {
    if (!claim.intent.providerResultId) {
      throw new HttpError(409, "The top-up checkout requires provider reconciliation");
    }
    return { url: claim.intent.providerResultId };
  }
  let url: string;
  try {
    url = await createCheckout(env, {
      organizationId: session.organizationId,
      productId: env.POLAR_PRODUCT_TOPUP,
      successUrl: successUrl(env),
      customerEmail: session.user.email,
    });
  } catch (error) {
    await markExternalEffectUnknown({
      pool: activePool,
      claim,
      errorCode: externalErrorCode(error, "POLAR_TOPUP"),
    });
    throw externalOutcomeUnknown(claim, error);
  }
  await confirmExternalEffect({
    pool: activePool,
    claim,
    providerResultId: url,
  });
  return { url };
};

export const billingHandlers: Record<string, RpcHandler> = {
  "billing.getEntitlements": getEntitlements,
  "billing.getCreditMeter": getCreditMeter,
  "billing.listLedger": listLedger,
  "billing.createCheckout": createCheckoutHandler,
  "billing.createPortalSession": createPortalSessionHandler,
  "billing.cancelSubscription": cancelSubscriptionHandler,
  "billing.createTopUp": createTopUpHandler,
};

export const billingMutations = [
  "billing.createCheckout",
  "billing.createPortalSession",
  "billing.cancelSubscription",
  "billing.createTopUp",
];
