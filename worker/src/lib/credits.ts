// Prepaid B.R.O. credit balance — the source of truth for the hard cap. Stored
// in millicredits (1 credit = 1000 tokens ⇒ 1 token = 1 millicredit), so all
// consumption is lossless integer math. Allowance resets each billing period;
// top-ups persist. Consumption drains the allowance first, then top-ups.
//
// All writes are raw single statements over the Neon HTTP driver (getSql), the
// same fresh-read pattern as session.ts — atomic per statement, no pool.
import type { Env } from "../types";
import { getSql } from "../db/client";
import { generatePublicIdCandidate } from "./publicIds";

const TOKENS_PER_CREDIT = 1000;
export const FREE_CREDIT_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

const toMillicredits = (credits: number): number =>
  Math.max(0, Math.round(credits)) * TOKENS_PER_CREDIT;

const uuid = () => crypto.randomUUID();
const ledgerId = () => generatePublicIdCandidate("creditLedger");

/** Remaining credits (allowance + top-up), floored. 0 when the org has no row. */
export async function creditsRemaining(env: Env, organizationId: string): Promise<number> {
  return (await creditStatus(env, organizationId)).remaining;
}

/**
 * Remaining credits AND whether a balance row exists. The `hasRow` flag lets
 * callers distinguish a *drained* org (row present, remaining 0 ⇒ paused) from a
 * *fresh/un-seeded* one (no row) — `creditsRemaining` returns 0 for both, which
 * mis-reports the meter and can't drive a correct "paused" signal.
 */
export async function creditStatus(
  env: Env,
  organizationId: string,
): Promise<{ allowance: number; topup: number; remaining: number; periodEnd: number | null; hasRow: boolean }> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT allowance_millicredits AS allowance, topup_millicredits AS topup, period_end
    FROM credit_balances WHERE organization_id = ${organizationId} LIMIT 1
  `) as Array<{ allowance: number | null; topup: number | null; period_end: number | string | null }>;
  const row = rows[0];
  if (!row) return { allowance: 0, topup: 0, remaining: 0, periodEnd: null, hasRow: false };
  const allowance = Math.floor(Number(row.allowance ?? 0) / TOKENS_PER_CREDIT);
  const topup = Math.floor(Number(row.topup ?? 0) / TOKENS_PER_CREDIT);
  return {
    allowance,
    topup,
    remaining: allowance + topup,
    periodEnd: row.period_end == null ? null : Number(row.period_end),
    hasRow: true,
  };
}

/** Ensure the Free plan's rolling 30-day allowance exists and has renewed. */
export async function ensureFreeAllowance(env: Env, organizationId: string): Promise<void> {
  const now = Date.now();
  const periodEnd = now + FREE_CREDIT_PERIOD_MS;
  const allowance = toMillicredits(100);
  const sql = getSql(env);
  const renewed = (await sql`
    INSERT INTO credit_balances
      (id, organization_id, allowance_millicredits, topup_millicredits, period_end, updated_at)
    VALUES (${uuid()}, ${organizationId}, ${allowance}, 0, ${periodEnd}, ${now})
    ON CONFLICT (organization_id) DO UPDATE SET
      allowance_millicredits = ${allowance}, period_end = ${periodEnd}, updated_at = ${now}
    WHERE credit_balances.period_end IS NULL OR credit_balances.period_end <= ${now}
    RETURNING organization_id
  `) as Array<{ organization_id: string }>;
  if (renewed.length === 0) return;
  await sql`
    INSERT INTO credit_ledger
      (id, organization_id, public_id, kind, millicredits, source, created_at)
    VALUES (${uuid()}, ${organizationId}, ${ledgerId()}, 'grant', ${allowance}, 'free_period', ${now})
  `;
}

/** Credits consumed in the active paid or Free allowance period, including top-up spend. */
export async function creditsUsedInCurrentPeriod(env: Env, organizationId: string): Promise<number> {
  const sql = getSql(env);
  const periods = (await sql`
    SELECT b.period_end, s.plan, s.status, s.current_period_start
    FROM credit_balances AS b
    LEFT JOIN org_subscriptions AS s ON s.organization_id = b.organization_id
    WHERE b.organization_id = ${organizationId}
    LIMIT 1
  `) as Array<{
    period_end: number | string | null;
    plan: string | null;
    status: string | null;
    current_period_start: number | string | null;
  }>;
  const period = periods[0];
  const paidPeriodStart =
    period?.plan &&
    period.plan !== "free" &&
    (period.status === "active" || period.status === "trialing") &&
    period.current_period_start != null
      ? Number(period.current_period_start)
      : null;
  const periodStart = paidPeriodStart ?? Math.max(0, Number(period?.period_end ?? 0) - FREE_CREDIT_PERIOD_MS);
  const rows = (await sql`
    SELECT COALESCE(SUM(CASE WHEN kind = 'consume' THEN -millicredits ELSE 0 END), 0) AS used
    FROM credit_ledger
    WHERE organization_id = ${organizationId} AND created_at >= ${periodStart}
  `) as Array<{ used: number | string | null }>;
  return Math.floor(Number(rows[0]?.used ?? 0) / TOKENS_PER_CREDIT);
}

/**
 * Consume `tokens` worth of credits. Atomic single statement: drains the period
 * allowance first, then top-ups, both floored at 0 — so a concurrent burst can
 * overshoot by at most one turn's tokens and never goes negative. Appends a
 * ledger row. No-op when the org has no balance row (nothing to consume).
 */
export async function consumeCredits(
  env: Env,
  organizationId: string,
  userId: string,
  tokens: number,
  source: string,
): Promise<void> {
  const delta = Math.max(0, Math.round(tokens));
  if (delta === 0) return;
  const sql = getSql(env);
  const now = Date.now();
  const rows = (await sql`
    UPDATE credit_balances SET
      allowance_millicredits =
        GREATEST(allowance_millicredits - LEAST(allowance_millicredits, ${delta}), 0),
      topup_millicredits =
        GREATEST(topup_millicredits - (${delta} - LEAST(allowance_millicredits, ${delta})), 0),
      updated_at = ${now}
    WHERE organization_id = ${organizationId}
    RETURNING allowance_millicredits AS allowance, topup_millicredits AS topup
  `) as Array<{ allowance: number; topup: number }>;
  const row = rows[0];
  if (!row) return;
  const balanceAfter = Number(row.allowance) + Number(row.topup);
  await sql`
    INSERT INTO credit_ledger
      (id, organization_id, public_id, kind, millicredits, balance_after, source, user_id, created_at)
    VALUES
      (${uuid()}, ${organizationId}, ${ledgerId()}, 'consume', ${-delta}, ${balanceAfter}, ${source}, ${userId}, ${now})
  `;
}

/** Create a balance row with `credits` of allowance if the org has none yet
 *  (idempotent; leaves an existing balance untouched). Used to seed the trial /
 *  Free allowance. Period resets for existing balances go through grantAllowance. */
export async function ensureBalance(
  env: Env,
  organizationId: string,
  credits: number,
  periodEnd: number | null,
): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  await sql`
    INSERT INTO credit_balances
      (id, organization_id, allowance_millicredits, topup_millicredits, period_end, updated_at)
    VALUES (${uuid()}, ${organizationId}, ${toMillicredits(credits)}, 0, ${periodEnd}, ${now})
    ON CONFLICT (organization_id) DO NOTHING
  `;
}

/** Set (reset) the period allowance to `credits`. Top-ups are untouched. */
export async function grantAllowance(
  env: Env,
  organizationId: string,
  credits: number,
  periodEnd: number | null,
): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  const allowance = toMillicredits(credits);
  await sql`
    INSERT INTO credit_balances
      (id, organization_id, allowance_millicredits, topup_millicredits, period_end, updated_at)
    VALUES (${uuid()}, ${organizationId}, ${allowance}, 0, ${periodEnd}, ${now})
    ON CONFLICT (organization_id) DO UPDATE SET
      allowance_millicredits = ${allowance}, period_end = ${periodEnd}, updated_at = ${now}
  `;
  await sql`
    INSERT INTO credit_ledger
      (id, organization_id, public_id, kind, millicredits, source, created_at)
    VALUES (${uuid()}, ${organizationId}, ${ledgerId()}, 'grant', ${allowance}, 'subscription_renewal', ${now})
  `;
}

/** Add `credits` of non-expiring top-up balance (from a paid top-up order). */
export async function addTopup(
  env: Env,
  organizationId: string,
  credits: number,
  source: string,
): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  const add = toMillicredits(credits);
  if (add === 0) return;
  // Idempotency: a Polar order.paid webhook can redeliver (delivery is
  // at-least-once), and the balance bump below is an INCREMENT, so a naive re-run
  // double-credits. Skip if this order's top-up was already applied — `source` is
  // `order:<id>`, unique per order. Sequential-retry safe (Polar retries with
  // backoff). A durable guarantee under CONCURRENT redelivery needs a partial
  // unique index on credit_ledger(organization_id, source) WHERE kind='topup';
  // add it before enabling top-ups in prod (POLAR_PRODUCT_TOPUP is unset today).
  const applied = (await sql`
    SELECT 1 FROM credit_ledger
    WHERE organization_id = ${organizationId} AND source = ${source} AND kind = 'topup'
    LIMIT 1
  `) as Array<unknown>;
  if (applied.length > 0) return;
  await sql`
    INSERT INTO credit_balances
      (id, organization_id, allowance_millicredits, topup_millicredits, updated_at)
    VALUES (${uuid()}, ${organizationId}, 0, ${add}, ${now})
    ON CONFLICT (organization_id) DO UPDATE SET
      topup_millicredits = credit_balances.topup_millicredits + ${add}, updated_at = ${now}
  `;
  await sql`
    INSERT INTO credit_ledger
      (id, organization_id, public_id, kind, millicredits, source, created_at)
    VALUES (${uuid()}, ${organizationId}, ${ledgerId()}, 'topup', ${add}, ${source}, ${now})
  `;
}
