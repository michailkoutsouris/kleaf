// Entitlements resolver unit test — runs directly against Neon.
//   DATABASE_URL=... bun scripts/billing-entitlements-test.ts
// Verifies: dormant → UNLIMITED; Free default; catalog plans; trial (live +
// lapsed); custom overrides; requireFeature gating.
import { getSql } from "../src/db/client";
import { requireFeature, resolveEntitlements } from "../src/lib/entitlements";
import type { Env } from "../src/types";

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const off = { DATABASE_URL: dbUrl } as Env; // BILLING_ENABLED unset
const on = { DATABASE_URL: dbUrl, BILLING_ENABLED: "true" } as Env;
const sql = getSql(off);
const base = `bill-ent-${Date.now()}`;

let failed = 0;
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failed += 1;
};

async function seed(
  orgId: string,
  f: {
    plan: string;
    status: string;
    isCustom?: boolean;
    seatLimit?: number;
    creditAllowance?: number;
    features?: Record<string, boolean>;
    trialEndsAt?: number;
  },
) {
  await sql`
    INSERT INTO org_subscriptions
      (id, organization_id, created_at, plan, status, is_custom, seat_limit, credit_allowance, features, trial_ends_at)
    VALUES (${crypto.randomUUID()}, ${orgId}, ${Date.now()}, ${f.plan}, ${f.status}, ${f.isCustom ?? false},
      ${f.seatLimit ?? null}, ${f.creditAllowance ?? null},
      ${f.features ? JSON.stringify(f.features) : null}::jsonb, ${f.trialEndsAt ?? null})
  `;
}

async function main() {
  // 1. Dormant → UNLIMITED (no DB row needed).
  const u = await resolveEntitlements(off, `${base}-x`);
  check("dormant → unlimited seats", u.seats === Infinity);
  check("dormant → unlimited credits", u.creditAllowance === Infinity);
  check("dormant → all features on", u.features.reportBuilder && u.features.sso);

  // 2. Armed, no row → Free.
  const free = await resolveEntitlements(on, `${base}-none`);
  check("armed + no row → Free plan", free.plan === "free");
  check("armed + no row → 2 seats / 100 credits", free.seats === 2 && free.creditAllowance === 100);
  check("armed + Free → reportBuilder locked", free.features.reportBuilder === false);

  // 3. Growth (active).
  const orgG = `${base}-g`;
  await seed(orgG, { plan: "growth", status: "active" });
  const g = await resolveEntitlements(on, orgG);
  check("growth → 10 seats / 2500 credits", g.seats === 10 && g.creditAllowance === 2500);
  check("growth → reportBuilder on, multiOrg off", g.features.reportBuilder && !g.features.multiOrg);

  // 4. Live trial → Growth entitlements.
  const orgT = `${base}-t`;
  await seed(orgT, { plan: "growth", status: "trialing", trialEndsAt: Date.now() + 86_400_000 });
  const t = await resolveEntitlements(on, orgT);
  check("live trial → growth seats + active", t.seats === 10 && t.isActive);

  // 5. Lapsed trial → Free.
  const orgX = `${base}-expired`;
  await seed(orgX, { plan: "growth", status: "trialing", trialEndsAt: Date.now() - 1000 });
  const x = await resolveEntitlements(on, orgX);
  check("lapsed trial → Free", x.plan === "free" && x.seats === 2);

  // 6. Custom (enterprise) overrides win.
  const orgC = `${base}-custom`;
  await seed(orgC, {
    plan: "business",
    status: "active",
    isCustom: true,
    seatLimit: 50,
    features: { multiOrg: true },
  });
  const c = await resolveEntitlements(on, orgC);
  check("custom → seat override 50", c.seats === 50);
  check("custom → only listed feature (multiOrg on, reportBuilder off)", c.features.multiOrg && !c.features.reportBuilder);

  // 7. A revoked Polar subscription must fall back to Free even when its stored
  // plan was paid/custom. This is the terminal state of scheduled cancellation.
  const orgCanceled = `${base}-canceled`;
  await seed(orgCanceled, {
    plan: "growth",
    status: "canceled",
    isCustom: true,
    seatLimit: 50,
    features: { reportBuilder: true },
  });
  const canceled = await resolveEntitlements(on, orgCanceled);
  check(
    "canceled paid/custom subscription → Free with no premium features",
    canceled.plan === "free" && canceled.seats === 2 && !canceled.features.reportBuilder,
  );

  // 8. requireFeature: dormant no-op; armed Free blocks with 402.
  let threwWhenDormant = false;
  try {
    await requireFeature(off, `${base}-none`, "reportBuilder");
  } catch {
    threwWhenDormant = true;
  }
  check("requireFeature dormant → no throw", !threwWhenDormant);

  let status402 = 0;
  try {
    await requireFeature(on, `${base}-none`, "reportBuilder");
  } catch (e) {
    status402 = (e as { status?: number }).status ?? -1;
  }
  check("requireFeature armed + Free → throws 402", status402 === 402);

  // cleanup
  await sql`DELETE FROM org_subscriptions WHERE organization_id LIKE ${base + "%"}`;

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll entitlement tests passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
