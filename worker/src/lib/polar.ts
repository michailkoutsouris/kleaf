// Polar.sh client + helpers. Org-as-customer: every Polar customer is linked to
// a Better Auth organization via `externalCustomerId = organizationId`. Uses the
// direct SDK (edge-compatible under nodejs_compat); all calls happen inside
// request handlers. Webhook signatures are verified manually with crypto.subtle
// (Standard Webhooks) rather than the SDK's Node-crypto `validateEvent`.
import { Polar } from "@polar-sh/sdk";
import type { Env } from "../types";

export const polarConfigured = (env: Env): boolean => Boolean(env.POLAR_ACCESS_TOKEN);

export function polarClient(env: Env): Polar {
  return new Polar({
    accessToken: env.POLAR_ACCESS_TOKEN,
    server: env.POLAR_SERVER === "production" ? "production" : "sandbox",
  });
}

// ── product ↔ plan map (from non-secret env vars; ids come from Phase 1 Polar
// product setup) ────────────────────────────────────────────────────────────
export function productToPlan(env: Env, productId: string | undefined): string | null {
  if (!productId) return null;
  const map: Record<string, string> = {};
  if (env.POLAR_PRODUCT_STARTER) map[env.POLAR_PRODUCT_STARTER] = "starter";
  if (env.POLAR_PRODUCT_GROWTH) map[env.POLAR_PRODUCT_GROWTH] = "growth";
  if (env.POLAR_PRODUCT_BUSINESS) map[env.POLAR_PRODUCT_BUSINESS] = "business";
  if (env.POLAR_PRODUCT_STARTER_ANNUAL) map[env.POLAR_PRODUCT_STARTER_ANNUAL] = "starter";
  if (env.POLAR_PRODUCT_GROWTH_ANNUAL) map[env.POLAR_PRODUCT_GROWTH_ANNUAL] = "growth";
  if (env.POLAR_PRODUCT_BUSINESS_ANNUAL) map[env.POLAR_PRODUCT_BUSINESS_ANNUAL] = "business";
  return map[productId] ?? null;
}

export const isTopupProduct = (env: Env, productId: string | undefined): boolean =>
  Boolean(productId && env.POLAR_PRODUCT_TOPUP && productId === env.POLAR_PRODUCT_TOPUP);

// ── checkout / portal ───────────────────────────────────────────────────────
export async function createCheckout(
  env: Env,
  opts: { organizationId: string; productId: string; successUrl: string; customerEmail?: string },
): Promise<string> {
  const checkout = await polarClient(env).checkouts.create({
    products: [opts.productId],
    externalCustomerId: opts.organizationId,
    successUrl: opts.successUrl,
    customerEmail: opts.customerEmail,
    metadata: { organizationId: opts.organizationId },
  });
  return checkout.url;
}

export async function createPortalSession(env: Env, organizationId: string): Promise<string> {
  const session = await polarClient(env).customerSessions.create({
    externalCustomerId: organizationId,
  });
  return session.customerPortalUrl;
}

export async function cancelSubscription(
  env: Env,
  subscriptionId: string,
  mode: "period_end" | "immediate",
): Promise<void> {
  if (mode === "immediate") {
    await polarClient(env).subscriptions.revoke({ id: subscriptionId });
    return;
  }
  await polarClient(env).subscriptions.update({
    id: subscriptionId,
    subscriptionUpdate: { cancelAtPeriodEnd: true },
  });
}

// Live balance/state from Polar (for reconciliation; our ledger stays the source
// of truth for enforcement). Returns null if the customer doesn't exist yet.
export async function getCustomerState(env: Env, organizationId: string): Promise<unknown | null> {
  try {
    return await polarClient(env).customers.getStateExternal({ externalId: organizationId });
  } catch {
    return null;
  }
}

// ── Standard Webhooks signature verification (crypto.subtle) ─────────────────
const b64ToBytes = (b64: string): Uint8Array =>
  Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes));

// Constant-time string compare (equal-length base64 signatures).
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const FIVE_MIN_MS = 5 * 60 * 1000;

/**
 * Verify a Polar (Standard Webhooks) signature over the raw body. The signed
 * content is `${webhook-id}.${webhook-timestamp}.${body}`; the secret is the
 * base64 payload after the `whsec_` prefix; `webhook-signature` is a
 * space-separated list of `v1,<base64 HMAC-SHA256>` entries. Also rejects
 * timestamps outside a 5-minute window (replay guard; dedup is the harder cap).
 */
export async function verifyPolarSignature(
  secret: string,
  headers: Headers,
  rawBody: string,
  now: number = Date.now(),
): Promise<boolean> {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const sigHeader = headers.get("webhook-signature");
  if (!id || !timestamp || !sigHeader) return false;

  const ts = Number(timestamp) * 1000;
  if (!Number.isFinite(ts) || Math.abs(now - ts) > FIVE_MIN_MS) return false;

  const keyB64 = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = await crypto.subtle.importKey(
    "raw",
    b64ToBytes(keyB64),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = `${id}.${timestamp}.${rawBody}`;
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed));
  const expected = bytesToB64(new Uint8Array(mac));

  // Header entries look like "v1,<sig> v1,<sig2>"; any match passes.
  return sigHeader
    .split(" ")
    .map((part) => part.split(",")[1])
    .some((sig) => sig && timingSafeEqual(sig, expected));
}
