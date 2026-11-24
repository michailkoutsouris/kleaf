// Seat/org hook test — runs directly against Neon.
//   DATABASE_URL=... bun scripts/billing-seats-test.ts
// Verifies: startGrowthTrial (idempotent), seatsUsed (members + pending
// invitations), membershipLimit, and beforeCreateInvitation blocking at the cap.
// Seeds Better Auth organization/user/member/invitation rows (they FK to each
// other) and cleans them up in FK order.
import { getSql } from "../src/db/client";
import {
  billingOrganizationOptions,
  seatsUsed,
  startGrowthTrial,
} from "../src/lib/billing-hooks";
import type { Env } from "../src/types";

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const env = { DATABASE_URL: dbUrl, BILLING_ENABLED: "true" } as Env;
const sql = getSql(env);
const uuid = () => crypto.randomUUID();
const base = `bill-seats-${Date.now()}`;
const mailMarker = `@${base}.seed`; // lets cleanup find the users we created

let failed = 0;
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failed += 1;
};

const ensureOrg = (org: string) =>
  sql`INSERT INTO "organization" (id, name, slug, "createdAt")
      VALUES (${org}, ${org}, ${org}, now()) ON CONFLICT (id) DO NOTHING`;

async function makeUser(): Promise<string> {
  const uid = uuid();
  await sql`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
            VALUES (${uid}, 'Seed', ${uid + mailMarker}, false, now(), now())`;
  return uid;
}

async function addMember(org: string) {
  await ensureOrg(org);
  const uid = await makeUser();
  await sql`INSERT INTO "member" (id, "organizationId", "userId", role, "createdAt")
            VALUES (${uuid()}, ${org}, ${uid}, 'editor', now())`;
}

async function addPendingInvite(org: string) {
  await ensureOrg(org);
  const inviter = await makeUser();
  await sql`INSERT INTO "invitation"
              (id, "organizationId", email, role, status, "expiresAt", "createdAt", "inviterId")
            VALUES (${uuid()}, ${org}, ${uuid() + mailMarker}, 'editor', 'pending',
                    now() + interval '7 days', now(), ${inviter})`;
}

const seedGrowth = (org: string) =>
  sql`INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status)
      VALUES (${uuid()}, ${org}, ${Date.now()}, 'growth', 'active')`;

const seedBusiness = (org: string) =>
  sql`INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status)
      VALUES (${uuid()}, ${org}, ${Date.now()}, 'business', 'active')`;

async function addOwnerMember(org: string, uid: string) {
  await ensureOrg(org);
  await sql`INSERT INTO "member" (id, "organizationId", "userId", role, "createdAt")
            VALUES (${uuid()}, ${org}, ${uid}, 'owner', now())`;
}

async function main() {
  // 1. startGrowthTrial → trialing growth row, idempotent.
  const orgT = `${base}-trial`;
  await startGrowthTrial(env, orgT);
  const t1 = (await sql`
    SELECT plan, status, trial_ends_at FROM org_subscriptions WHERE organization_id = ${orgT}
  `) as Array<{ plan: string; status: string; trial_ends_at: number }>;
  check(
    "trial → growth/trialing row with future trial_ends_at",
    t1[0]?.plan === "growth" && t1[0]?.status === "trialing" && Number(t1[0]?.trial_ends_at) > Date.now(),
  );
  await startGrowthTrial(env, orgT);
  const t2 = (await sql`
    SELECT count(*)::int AS n FROM org_subscriptions WHERE organization_id = ${orgT}
  `) as Array<{ n: number }>;
  check("trial is idempotent (still 1 row)", Number(t2[0].n) === 1);

  // 2. seatsUsed = members + pending invitations.
  const orgS = `${base}-seats`;
  await addMember(orgS);
  await addMember(orgS);
  await addPendingInvite(orgS);
  check("seatsUsed = 2 members + 1 pending invite = 3", (await seatsUsed(env, orgS)) === 3);

  // 3. membershipLimit = plan seats.
  await seedGrowth(orgS);
  const opts = billingOrganizationOptions(env);
  check("membershipLimit = growth seats (10)", (await opts.membershipLimit(null, { id: orgS })) === 10);

  // 4. beforeCreateInvitation under the cap → allowed.
  let threwUnder = false;
  try {
    await opts.organizationHooks.beforeCreateInvitation({ organization: { id: orgS } });
  } catch {
    threwUnder = true;
  }
  check("invite under seat limit → allowed", !threwUnder);

  // 5. At the cap (10 members) → invite blocked.
  const orgF = `${base}-full`;
  await seedGrowth(orgF);
  for (let i = 0; i < 10; i += 1) await addMember(orgF);
  let threwFull = false;
  try {
    await opts.organizationHooks.beforeCreateInvitation({ organization: { id: orgF } });
  } catch {
    threwFull = true;
  }
  check("invite at seat limit → blocked", threwFull);

  // 6. beforeCreateOrganization — plan org limit + trial-farming guard.
  const uNew = await makeUser();
  let blockedFirst = false;
  try {
    await opts.organizationHooks.beforeCreateOrganization({ user: { id: uNew } });
  } catch {
    blockedFirst = true;
  }
  check("beforeCreateOrganization: user's first org allowed", !blockedFirst);

  const uFree = await makeUser();
  const orgFree = `${base}-free1`;
  await addOwnerMember(orgFree, uFree); // no subscription row → Free (multiOrg off)
  let blockedSecondFree = false;
  try {
    await opts.organizationHooks.beforeCreateOrganization({ user: { id: uFree } });
  } catch {
    blockedSecondFree = true;
  }
  check("beforeCreateOrganization: Free plan blocks a 2nd org", blockedSecondFree);

  const uBiz = await makeUser();
  const orgBiz = `${base}-biz1`;
  await addOwnerMember(orgBiz, uBiz);
  await seedBusiness(orgBiz); // Business → multiOrg on, orgs=3
  let blockedSecondBiz = false;
  try {
    await opts.organizationHooks.beforeCreateOrganization({ user: { id: uBiz } });
  } catch {
    blockedSecondBiz = true;
  }
  check("beforeCreateOrganization: Business plan allows a 2nd org", !blockedSecondBiz);

  // 7. afterCreateOrganization grants the trial only for a user's FIRST org.
  const uFirst = await makeUser();
  const orgFirst = `${base}-first`;
  await addOwnerMember(orgFirst, uFirst);
  await opts.organizationHooks.afterCreateOrganization({
    organization: { id: orgFirst },
    user: { id: uFirst },
  });
  const firstSub = (await sql`
    SELECT count(*)::int AS n FROM org_subscriptions WHERE organization_id = ${orgFirst}
  `) as Array<{ n: number }>;
  check("afterCreateOrganization: first org gets a trial subscription", Number(firstSub[0].n) === 1);

  const orgSecond = `${base}-second`;
  await addOwnerMember(orgSecond, uBiz); // uBiz already owns orgBiz
  await opts.organizationHooks.afterCreateOrganization({
    organization: { id: orgSecond },
    user: { id: uBiz },
  });
  const secondSub = (await sql`
    SELECT count(*)::int AS n FROM org_subscriptions WHERE organization_id = ${orgSecond}
  `) as Array<{ n: number }>;
  check("afterCreateOrganization: extra org does NOT self-mint a trial", Number(secondSub[0].n) === 0);

  // cleanup — FK order: member/invitation → org_subscriptions → user → organization.
  for (const o of [orgT, orgS, orgF, orgFree, orgBiz, orgFirst, orgSecond]) {
    await sql`DELETE FROM "member" WHERE "organizationId" = ${o}`;
    await sql`DELETE FROM "invitation" WHERE "organizationId" = ${o}`;
    await sql`DELETE FROM org_subscriptions WHERE organization_id = ${o}`;
  }
  await sql`DELETE FROM "user" WHERE email LIKE ${"%" + mailMarker}`;
  await sql`DELETE FROM "organization" WHERE id LIKE ${base + "%"}`;

  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll seat/trial tests passed");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
