// Better Auth `organization` plugin options that enforce plan seat limits and
// seed the signup trial. Kept out of auth.ts so the auth config stays lean and
// these are unit-testable. Only spread into the plugin config when billing is
// armed — while dormant the org plugin keeps its current uncapped-seat
// behaviour, so nothing changes for existing users.
import { APIError } from "better-auth/api";
import type { Env } from "../types";
import { getSql } from "../db/client";
import { PLAN_CATALOG, resolveEntitlements } from "./entitlements";
import { ensureBalance } from "./credits";

const TRIAL_DAYS = 14;

// Org ids the user owns — used to enforce the plan's org limit and to grant the
// signup trial only for a user's first org (not every org they create).
export async function ownedOrgs(env: Env, userId: string): Promise<string[]> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT "organizationId" AS id FROM "member"
    WHERE "userId" = ${userId} AND "role" = 'owner'
  `) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

// Members + pending invitations currently counting against an org's seats.
// (`membershipLimit` counts members only; invitations must be counted too so a
// burst of invites can't overshoot the plan.)
export async function seatsUsed(env: Env, organizationId: string): Promise<number> {
  const sql = getSql(env);
  const rows = (await sql`
    SELECT
      (SELECT count(*) FROM "member" WHERE "organizationId" = ${organizationId})
      + (SELECT count(*) FROM "invitation"
         WHERE "organizationId" = ${organizationId} AND "status" = 'pending') AS used
  `) as Array<{ used: number | string }>;
  return Number(rows[0]?.used ?? 0);
}

// A newly created org starts on a 14-day Growth trial (idempotent).
export async function startGrowthTrial(env: Env, organizationId: string): Promise<void> {
  const sql = getSql(env);
  const now = Date.now();
  const trialEnd = now + TRIAL_DAYS * 86_400_000;
  await sql`
    INSERT INTO org_subscriptions (id, organization_id, created_at, plan, status, trial_ends_at)
    VALUES (${crypto.randomUUID()}, ${organizationId}, ${now}, 'growth', 'trialing', ${trialEnd})
    ON CONFLICT (organization_id) DO NOTHING
  `;
  // Seed the trial's credit allowance (idempotent).
  await ensureBalance(env, organizationId, PLAN_CATALOG.growth.creditAllowance, trialEnd);
}

export function billingOrganizationOptions(env: Env) {
  return {
    // Hard member cap enforced by Better Auth when adding a member.
    membershipLimit: async (
      _user: unknown,
      organization: { id: string },
    ): Promise<number> => {
      const { seats } = await resolveEntitlements(env, organization.id);
      return Number.isFinite(seats) ? seats : Number.MAX_SAFE_INTEGER;
    },
    organizationHooks: {
      // Block invites that would push members + pending invitations over the cap.
      beforeCreateInvitation: async (data: {
        organization: { id: string };
      }): Promise<void> => {
        const { seats } = await resolveEntitlements(env, data.organization.id);
        if (Number.isFinite(seats) && (await seatsUsed(env, data.organization.id)) >= seats) {
          throw new APIError("FORBIDDEN", {
            message:
              "You've reached your plan's seat limit. Upgrade or add a seat to invite more members.",
          });
        }
      },
      // Enforce the plan's organization limit BEFORE the org row is created — a
      // throw here blocks cleanly (no half-provisioned org). A user's first org is
      // always allowed (it gets the trial); additional orgs require a plan whose
      // `multiOrg` feature is on and whose org limit isn't yet reached. This also
      // closes the trial-farming hole: a blocked create never reaches the trial
      // grant below.
      beforeCreateOrganization: async (data: {
        user?: { id?: string };
      }): Promise<void> => {
        const userId = data.user?.id;
        if (!userId) return; // system action / no user context — don't block
        const owned = await ownedOrgs(env, userId);
        if (owned.length === 0) return; // first org — always allowed
        for (const orgId of owned) {
          const ent = await resolveEntitlements(env, orgId);
          if (ent.features.multiOrg && owned.length < ent.orgs) return; // plan allows another
        }
        throw new APIError("FORBIDDEN", {
          message:
            "Your plan doesn't include additional organizations. Upgrade to Business to add more.",
        });
      },
      afterCreateOrganization: async (data: {
        organization: { id: string };
        user?: { id?: string };
      }): Promise<void> => {
        try {
          // Only a user's FIRST org gets the automatic Growth trial — otherwise a
          // user could mint fresh trials by creating (and deleting) orgs.
          const userId = data.user?.id;
          if (userId) {
            const others = (await ownedOrgs(env, userId)).filter(
              (id) => id !== data.organization.id,
            );
            if (others.length > 0) return;
          }
          await startGrowthTrial(env, data.organization.id);
        } catch (err) {
          // Non-fatal: org creation must still succeed. A missing trial
          // subscription/balance is self-healed on the first entitlement/credit
          // check (see overBudget in bro/usage.ts).
          console.error(
            "[billing] startGrowthTrial failed for org",
            data.organization.id,
            err,
          );
        }
      },
    },
  };
}
