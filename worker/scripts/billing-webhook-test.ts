// Polar webhook test — runs directly against Neon.
//   DATABASE_URL=... bun scripts/billing-webhook-test.ts
// Verifies: Standard Webhooks signature (valid / tampered / stale / missing),
// the event→effect handlers (subscription create grants allowance, top-up adds,
// cancel flag), and polar_events idempotency.
import { getSql } from "../src/db/client";
import { verifyPolarSignature } from "../src/lib/polar";
import { checkoutProductForPlan, handlePolarEvent } from "../src/routes/billing";
import { consumeCredits, creditsRemaining, creditStatus } from "../src/lib/credits";
import { resolveEntitlements } from "../src/lib/entitlements";
import { productToPlan } from "../src/lib/polar";
import type { Env } from "../src/types";

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const GROWTH_PROD = "prod_growth_test";
const GROWTH_ANNUAL_PROD = "prod_growth_annual_test";
const TOPUP_PROD = "prod_topup_test";
const env = {
  DATABASE_URL: dbUrl,
  BILLING_ENABLED: "true",
  POLAR_PRODUCT_GROWTH: GROWTH_PROD,
  POLAR_PRODUCT_GROWTH_ANNUAL: GROWTH_ANNUAL_PROD,
  POLAR_PRODUCT_TOPUP: TOPUP_PROD,
} as Env;
const sql = getSql(env);
const base = `bill-wh-${Date.now()}`;

let failed = 0;
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failed += 1;
};

const bytesFromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
async function sign(keyB64: string, id: string, ts: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    bytesFromB64(keyB64),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`));
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}
const h = (obj: Record<string, string>) => {
  const x = new Headers();
  for (const k of Object.keys(obj)) x.set(k, obj[k]);
  return x;
};

async function main() {
  // ── signature verification ──
  const keyB64 = btoa("supersecret-webhook-key-0123456789");
  const secret = `whsec_${keyB64}`;
  const now = Date.now();
  const ts = String(Math.floor(now / 1000));
  const id = "evt_test_1";
  const body = JSON.stringify({ type: "ping" });
  const sig = await sign(keyB64, id, ts, body);
  const good = h({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` });

  check("valid signature verifies", await verifyPolarSignature(secret, good, body, now));
  check("tampered body rejected", !(await verifyPolarSignature(secret, good, `${body}x`, now)));
  check(
    "stale timestamp rejected",
    !(await verifyPolarSignature(
      secret,
      h({ "webhook-id": id, "webhook-timestamp": String(Math.floor(now / 1000) - 3600), "webhook-signature": `v1,${sig}` }),
      body,
      now,
    )),
  );
  check("missing headers rejected", !(await verifyPolarSignature(secret, h({}), body, now)));

  // ── monthly/annual checkout product mapping ──
  check("checkoutProductForPlan resolves monthly product", checkoutProductForPlan(env, "growth", "monthly") === GROWTH_PROD);
  check("checkoutProductForPlan resolves annual product", checkoutProductForPlan(env, "growth", "annual") === GROWTH_ANNUAL_PROD);
  check("annual product maps back to plan", productToPlan(env, GROWTH_ANNUAL_PROD) === "growth");

  // ── event → effect (REAL snake_case wire payload; org via customer.external_id) ──
  const org = `${base}-org`;
  const period1Start = now;
  await handlePolarEvent(env, "subscription.created", {
    id: "sub_1",
    status: "active",
    product_id: GROWTH_PROD,
    customer_id: "cus_1",
    customer: { external_id: org }, // snake_case org fallback (no metadata)
    current_period_start: new Date(period1Start).toISOString(),
    current_period_end: new Date(period1Start + 30 * 86_400_000).toISOString(),
  });
  const subRows = (await sql`
    SELECT plan, status, polar_subscription_id, polar_customer_id, current_period_start
    FROM org_subscriptions WHERE organization_id = ${org}
  `) as Array<{
    plan: string;
    status: string;
    polar_subscription_id: string;
    polar_customer_id: string | null;
    current_period_start: number | null;
  }>;
  check(
    "snake_case subscription.created → growth/active linked (org via customer.external_id)",
    subRows[0]?.plan === "growth" && subRows[0]?.status === "active" && subRows[0]?.polar_subscription_id === "sub_1",
  );
  check("snake_case → customer_id + current_period_start stored (not null)",
    subRows[0]?.polar_customer_id === "cus_1" && Number(subRows[0]?.current_period_start) === period1Start);
  check("subscription.created → 2500 credit allowance granted", (await creditsRemaining(env, org)) === 2500);

  // ── period-rollover guard: an in-period subscription.updated must NOT refill ──
  await consumeCredits(env, org, "u1", 500_000, "test"); // spend 500 credits → 2000 left
  check("consumed 500 → 2000 remaining", (await creditsRemaining(env, org)) === 2000);
  await handlePolarEvent(env, "subscription.updated", {
    id: "sub_1",
    status: "active",
    product_id: GROWTH_PROD,
    customer: { external_id: org },
    current_period_start: new Date(period1Start).toISOString(), // SAME period
    current_period_end: new Date(period1Start + 30 * 86_400_000).toISOString(),
  });
  check("in-period subscription.updated → allowance NOT refilled (still 2000)", (await creditsRemaining(env, org)) === 2000);

  // ── genuine new period → allowance resets to the plan max ──
  const period2Start = period1Start + 30 * 86_400_000;
  await handlePolarEvent(env, "subscription.updated", {
    id: "sub_1",
    status: "active",
    product_id: GROWTH_PROD,
    customer: { external_id: org },
    current_period_start: new Date(period2Start).toISOString(), // advanced period
    current_period_end: new Date(period2Start + 30 * 86_400_000).toISOString(),
  });
  check("new period → allowance reset to 2500", (await creditsRemaining(env, org)) === 2500);

  await handlePolarEvent(env, "order.paid", {
    id: "ord_1",
    product_id: TOPUP_PROD,
    customer: { external_id: org },
  });
  check("order.paid (top-up) → +1000 credits (3500)", (await creditsRemaining(env, org)) === 3500);
  // Redelivery of the SAME order must not double-credit (addTopup idempotency).
  await handlePolarEvent(env, "order.paid", {
    id: "ord_1",
    product_id: TOPUP_PROD,
    customer: { external_id: org },
  });
  check("order.paid redelivery → still 3500 (idempotent top-up)", (await creditsRemaining(env, org)) === 3500);

  await handlePolarEvent(env, "subscription.canceled", { id: "sub_1" });
  const cancelRows = (await sql`
    SELECT cancel_at_period_end FROM org_subscriptions WHERE organization_id = ${org}
  `) as Array<{ cancel_at_period_end: boolean }>;
  check("subscription.canceled → cancelAtPeriodEnd true", cancelRows[0]?.cancel_at_period_end === true);

  await handlePolarEvent(env, "subscription.revoked", { id: "sub_1" });
  const revoked = await resolveEntitlements(env, org);
  const revokedBalance = await creditStatus(env, org);
  check(
    "subscription.revoked → Free entitlements with premium features removed",
    revoked.plan === "free" && revoked.seats === 2 && !revoked.features.reportBuilder,
  );
  check(
    "subscription.revoked → Free allowance resets while top-up credits persist",
    revokedBalance.allowance === 100 && revokedBalance.topup === 1000,
  );

  // ── idempotency keyed on PROCESSED, not row existence (route claim semantics) ──
  const eid = `${base}-evt`;
  const claim = () =>
    sql`
      INSERT INTO polar_events (id, event_id, event_type, received_at)
      VALUES (${crypto.randomUUID()}, ${eid}, 'x', ${now})
      ON CONFLICT (event_id) DO UPDATE SET event_type = EXCLUDED.event_type
      RETURNING processed
    ` as Promise<Array<{ processed: boolean | null }>>;
  const first = await claim();
  check("first delivery → unprocessed (would run handler)", first[0]?.processed === false);
  const retryBeforeSuccess = await claim();
  check("retry while still unprocessed → reprocesses (not deduped)", retryBeforeSuccess[0]?.processed === false);
  await sql`UPDATE polar_events SET processed = true WHERE event_id = ${eid}`;
  const retryAfterSuccess = await claim();
  check("retry after success → deduped (processed true)", retryAfterSuccess[0]?.processed === true);

  // cleanup
  await sql`DELETE FROM credit_ledger WHERE organization_id = ${org}`;
  await sql`DELETE FROM credit_balances WHERE organization_id = ${org}`;
  await sql`DELETE FROM org_subscriptions WHERE organization_id = ${org}`;
  await sql`DELETE FROM polar_events WHERE event_id = ${eid}`;

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll webhook tests passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
