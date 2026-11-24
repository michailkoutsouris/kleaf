// Credit-ledger unit test — runs directly against Neon.
//   DATABASE_URL=... bun scripts/billing-credits-test.ts
// Verifies: allowance→topup drain order, overage floors at 0 (never negative),
// concurrent consumption doesn't clobber, and ledger rows are written.
import { getSql } from "../src/db/client";
import {
  addTopup,
  consumeCredits,
  creditStatus,
  creditsRemaining,
  creditsUsedInCurrentPeriod,
  ensureFreeAllowance,
  grantAllowance,
} from "../src/lib/credits";
import { overBudget } from "../src/bro/usage";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
if (!env.DATABASE_URL) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const sql = getSql(env);
const base = `bill-credits-${Date.now()}`;
const user = "u-test";

let failed = 0;
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failed += 1;
};

async function main() {
  const org = `${base}-a`;

  check("no balance row → 0 remaining", (await creditsRemaining(env, org)) === 0);

  await grantAllowance(env, org, 100, Date.now() + 30 * 86_400_000);
  check("grant 100 → 100 remaining", (await creditsRemaining(env, org)) === 100);

  // 1500 tokens = 1500 millicredits → allowance 100000 → 98500 → floor 98.
  await consumeCredits(env, org, user, 1500, "bro_turn");
  check("consume 1500 tokens → 98 remaining", (await creditsRemaining(env, org)) === 98);

  // top-up 50 credits → remaining floor((98500 + 50000)/1000) = 148.
  await addTopup(env, org, 50, "topup");
  check("topup 50 → 148 remaining", (await creditsRemaining(env, org)) === 148);

  // Overage: 1 credit allowance, consume 5000 tokens → floors at 0, not negative.
  const orgOver = `${base}-over`;
  await grantAllowance(env, orgOver, 1, null);
  await consumeCredits(env, orgOver, user, 5000, "bro_turn");
  check("overage → 0 remaining (never negative)", (await creditsRemaining(env, orgOver)) === 0);
  const balOver = (await sql`
    SELECT allowance_millicredits AS a, topup_millicredits AS t
    FROM credit_balances WHERE organization_id = ${orgOver}
  `) as Array<{ a: number; t: number }>;
  check(
    "overage → allowance & topup both floored to 0",
    Number(balOver[0].a) === 0 && Number(balOver[0].t) === 0,
  );

  // Concurrency: 10 parallel consumes of 1 credit against a 100-credit balance.
  const orgConc = `${base}-conc`;
  await grantAllowance(env, orgConc, 100, null);
  await Promise.all(
    Array.from({ length: 10 }, () => consumeCredits(env, orgConc, user, 1000, "bro_turn")),
  );
  check(
    "10 concurrent 1-credit consumes → 90 remaining (no clobber)",
    (await creditsRemaining(env, orgConc)) === 90,
  );

  // Ledger recorded grant + consume + topup on the first org.
  const led = (await sql`
    SELECT kind, count(*)::int AS n FROM credit_ledger
    WHERE organization_id = ${org} GROUP BY kind
  `) as Array<{ kind: string; n: number }>;
  const kinds = Object.fromEntries(led.map((r) => [r.kind, Number(r.n)]));
  check("ledger has grant + consume + topup", kinds.grant >= 1 && kinds.consume >= 1 && kinds.topup >= 1);

  // creditStatus distinguishes a fresh org (no row) from a present one.
  const orgStatus = `${base}-status`;
  const freshStatus = await creditStatus(env, orgStatus);
  check("creditStatus fresh → hasRow false, remaining 0", !freshStatus.hasRow && freshStatus.remaining === 0);
  await grantAllowance(env, orgStatus, 30, null);
  const grantedStatus = await creditStatus(env, orgStatus);
  check("creditStatus after grant → hasRow true, remaining 30", grantedStatus.hasRow && grantedStatus.remaining === 30);

  // overBudget self-heal (armed): an entitled org with NO balance row must not be
  // permanently blocked — it self-heals to the plan allowance instead of reading 0.
  const armed = { ...env, BILLING_ENABLED: "true" } as Env;
  const orgHeal = `${base}-heal`;
  await sql`INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status)
            VALUES (${crypto.randomUUID()}, ${orgHeal}, ${Date.now()}, 'growth', 'active')`;
  check("self-heal precondition: no balance row", !(await creditStatus(env, orgHeal)).hasRow);
  const healGate = await overBudget(armed, null as never, orgHeal, user, Date.now());
  check("overBudget self-heal → not over", healGate.over === false && healGate.reason === "credits");
  const healed = await creditStatus(env, orgHeal);
  check("overBudget self-heal → seeded the 2500 growth balance", healed.hasRow && healed.remaining === 2500);

  // Drained org (row present, 0 remaining) → over budget.
  const orgDrain = `${base}-drain`;
  await sql`INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status)
            VALUES (${crypto.randomUUID()}, ${orgDrain}, ${Date.now()}, 'growth', 'active')`;
  await grantAllowance(armed, orgDrain, 1, null);
  await consumeCredits(armed, orgDrain, user, 5000, "bro_turn");
  const drainGate = await overBudget(armed, null as never, orgDrain, user, Date.now());
  check("overBudget drained → over", drainGate.over === true && drainGate.reason === "credits");

  // Free allowance renews lazily at the period boundary and preserves top-ups.
  const orgFree = `${base}-free`;
  await grantAllowance(armed, orgFree, 5, Date.now() - 1);
  await addTopup(armed, orgFree, 10, "free-topup");
  await consumeCredits(armed, orgFree, user, 6_000, "bro_turn");
  await ensureFreeAllowance(armed, orgFree);
  const renewedFree = await creditStatus(armed, orgFree);
  check(
    "Free renewal restores 100 allowance and preserves remaining top-up credits",
    renewedFree.allowance === 100 && renewedFree.topup === 9,
  );
  await consumeCredits(armed, orgFree, user, 2_000, "bro_turn");
  check(
    "current-period usage starts at the Free renewal grant",
    (await creditsUsedInCurrentPeriod(armed, orgFree)) === 2,
  );

  // cleanup
  for (const o of [org, orgOver, orgConc, orgStatus, orgHeal, orgDrain, orgFree]) {
    await sql`DELETE FROM credit_ledger WHERE organization_id = ${o}`;
    await sql`DELETE FROM credit_balances WHERE organization_id = ${o}`;
    await sql`DELETE FROM org_subscriptions WHERE organization_id = ${o}`;
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll credit tests passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
