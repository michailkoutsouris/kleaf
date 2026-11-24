import type { Hono } from "hono";
import type { Pool } from "@neondatabase/serverless";
import { and, eq, gt, sql } from "drizzle-orm";
import { createAuth } from "../auth";
import { resolveAuthSession } from "../session";
import { getDb } from "../db/client";
import { profiles, resetAttempts } from "../db/schema";
import {
  buildUserContextResponse,
  clearOrganizationData,
  deleteOrganizationData,
  exportOrganizationData,
  analyzeImport,
  applyImport,
  resolveUserContext,
  type OrganizationBackupTables,
  type ImportDecisionMap,
} from "../lib/orgContext";
import { buildCreateSyncFields } from "../lib/sync";
import {
  runOrgRawMutation,
  runUserMutation,
} from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { RpcError } from "../lib/rpc-error";
import type { Env } from "../types";

type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

const THEMES = new Set(["light", "dark", "system"]);
const LANGS = new Set(["el", "en"]);
const RADII = new Set(["rounded", "sharp"]);

const RESET_MAX_ATTEMPTS = 3;
const RESET_WINDOW_MS = 15 * 60 * 1000;

function parts(c: any) {
  const pool = c.get("pool") as Pool;
  const auth = createAuth(c.env, pool);
  const db = getDb(c.env);
  const headers = c.req.raw.headers as Headers;
  return { pool, auth, db, headers };
}

function requireIdempotencyKey(c: any): string {
  const key = String(c.req.header("Idempotency-Key") ?? "").trim();
  if (!key) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_IDENTITY_REQUIRED",
      message: "Idempotency-Key is required for every business change.",
      retryable: false,
    });
  }
  return key;
}

function queryRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

function bindOrganizationContext(c: any, organizationId: string) {
  const requested = String(
    c.req.header("X-Korvin-Organization-Id") ?? "",
  ).trim();
  if (c.env.SYNC_ENFORCE_ORG_HEADER === "true" && !requested) {
    throw new RpcError({
      status: 428,
      code: "ORG_CONTEXT_REQUIRED",
      message: "Refresh the application before changing organization data.",
    });
  }
  if (requested && requested !== organizationId) {
    throw new RpcError({
      status: 409,
      code: "ORG_CONTEXT_CHANGED",
      message: "The active organization changed. Refresh and try again.",
      details: {
        requestedOrganizationId: requested,
        activeOrganizationId: organizationId,
      },
    });
  }
  c.header("X-Korvin-Organization-Id", organizationId);
}

/**
 * Custom auth/user/org endpoints — port of the bespoke routes in
 * convex/http.ts + convex/auth/httpApi.ts. The standard Better Auth surface
 * (/api/auth/*) is mounted separately in index.ts.
 */
export function registerAuthRoutes(app: App) {
  // ── GET /api/user/context ────────────────────────────────────────────────
  app.get("/api/user/context", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    return c.json(buildUserContextResponse(ctx));
  });

  // ── GET /api/user/linked-accounts ────────────────────────────────────────
  app.get("/api/user/linked-accounts", async (c) => {
    const { auth, pool, headers } = parts(c);
    const session = await resolveAuthSession(auth, headers);
    if (!session?.user) return c.json({ error: "Not authenticated" }, 401);

    const { rows } = await pool.query(
      'SELECT "id", "providerId", "createdAt" FROM "account" WHERE "userId" = $1',
      [session.user.id],
    );
    const accounts = rows
      .filter((a) => a.providerId !== "credential")
      .map((a) => ({
        id: a.id,
        providerId: a.providerId,
        createdAt: a.createdAt,
      }));
    return c.json({ accounts });
  });

  // ── POST /api/user/update-profile ────────────────────────────────────────
  app.post("/api/user/update-profile", async (c) => {
    const { auth, pool, headers } = parts(c);
    const session = await resolveAuthSession(auth, headers);
    if (!session?.user) return c.json({ error: "Not authenticated" }, 401);
    const clientMutationId = requireIdempotencyKey(c);

    const body = await c.req.json().catch(() => ({}));
    const firstName = String(body.firstName ?? "").trim();
    const lastName = String(body.lastName ?? "").trim();
    if (!firstName) return c.json({ error: "First name is required" }, 400);

    const result = await runUserMutation(
      {
        pool,
        userId: session.user.id,
        operationName: "user.updateProfile",
        clientMutationId,
        request: body,
        actorUserId: session.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: "user", publicId: session.user.id },
        ]);
        const name = [firstName, lastName].filter(Boolean).join(" ");
        await tx.execute(sql`
          UPDATE "user"
          SET "name" = ${name}, "firstName" = ${firstName},
              "lastName" = ${lastName}, "updatedAt" = ${new Date()}
          WHERE "id" = ${session.user.id}
        `);
        return {
          result: {
            message: "Profile updated successfully",
            user: {
              email: session.user.email,
              first_name: firstName,
              last_name: lastName,
            },
          },
        };
      },
    );

    return c.json(result);
  });

  // ── POST /api/user/unlink-account ────────────────────────────────────────
  app.post("/api/user/unlink-account", async (c) => {
    const { auth, pool, headers } = parts(c);
    const session = await resolveAuthSession(auth, headers);
    if (!session?.user) return c.json({ error: "Not authenticated" }, 401);
    const clientMutationId = requireIdempotencyKey(c);

    const body = await c.req.json().catch(() => ({}));
    const providerId = String(body.providerId ?? "").trim();
    if (!providerId) return c.json({ error: "Provider ID is required" }, 400);

    const result = await runUserMutation(
      {
        pool,
        userId: session.user.id,
        operationName: "user.unlinkAccount",
        clientMutationId,
        request: body,
        actorUserId: session.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: "account", publicId: session.user.id },
        ]);
        const accountResult = await tx.execute(sql`
          SELECT "id", "providerId" FROM "account"
          WHERE "userId" = ${session.user.id}
          ORDER BY "id"
          FOR UPDATE
        `);
        const all = queryRows<{ id: string; providerId: string }>(accountResult);
        if (all.length <= 1) {
          throw new RpcError({
            status: 400,
            code: "ONLY_AUTH_METHOD",
            message: "Cannot unlink your only authentication method.",
          });
        }
        const target = all.find((account) => account.providerId === providerId);
        if (!target) {
          throw new RpcError({
            status: 404,
            code: "LINKED_ACCOUNT_NOT_FOUND",
            message: "Linked account not found.",
          });
        }
        if (target.providerId === "credential") {
          throw new RpcError({
            status: 400,
            code: "CREDENTIAL_UNLINK_FORBIDDEN",
            message: "Cannot unlink credential account via this endpoint.",
          });
        }
        await tx.execute(sql`
          DELETE FROM "account"
          WHERE "id" = ${target.id} AND "userId" = ${session.user.id}
        `);
        return { result: { message: "Account unlinked successfully" } };
      },
    );
    return c.json(result);
  });

  // ── PUT /api/user/preferences ────────────────────────────────────────────
  app.put("/api/user/preferences", async (c) => {
    const { auth, pool, headers } = parts(c);
    const session = await resolveAuthSession(auth, headers);
    if (!session?.user) return c.json({ error: "Not authenticated" }, 401);
    const clientMutationId = requireIdempotencyKey(c);

    const body = await c.req.json().catch(() => ({}));
    const patch: Record<string, unknown> = {};
    if (typeof body.theme === "string" && THEMES.has(body.theme.trim()))
      patch.theme = body.theme.trim();
    if (typeof body.language === "string" && LANGS.has(body.language.trim()))
      patch.language = body.language.trim();
    if (
      typeof body.borderRadius === "string" &&
      RADII.has(body.borderRadius.trim())
    )
      patch.borderRadius = body.borderRadius.trim();
    if (Array.isArray(body.pinnedOperations))
      patch.pinnedOperations = body.pinnedOperations.map(String);

    const expectedVersion =
      typeof body.expectedVersion === "number" ? body.expectedVersion : undefined;
    const result = await runUserMutation(
      {
        pool,
        userId: session.user.id,
        operationName: "user.preferences.update",
        clientMutationId,
        request: body,
        expectedVersion,
        actorUserId: session.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: "profiles", publicId: session.user.id },
        ]);
        const loadCurrent = async () =>
          (
            await tx
              .select()
              .from(profiles)
              .where(eq(profiles.userId, session.user.id))
              .limit(1)
          )[0] ?? null;
        const now = Date.now();
        const existing = await loadCurrent();
        if (existing) {
          const updated = await tx
            .update(profiles)
            .set({
              ...patch,
              version: atomicVersionIncrement(profiles.version),
              updatedAt: now,
              updatedByUserId: session.user.id,
            })
            .where(
              expectedVersion == null
                ? eq(profiles.id, existing.id)
                : and(
                    eq(profiles.id, existing.id),
                    eq(profiles.version, expectedVersion),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent,
              safeCurrent: (row) => ({
                theme: row.theme,
                language: row.language,
                borderRadius: row.borderRadius,
                pinnedOperations: row.pinnedOperations,
                version: row.version,
              }),
            });
          }
        } else {
          await tx.insert(profiles).values({
            userId: session.user.id,
            ...patch,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId: session.user.id }),
          });
        }
        const current = await loadCurrent();
        return {
          result: {
            message: "Preferences updated successfully",
            version: current?.version ?? 1,
          },
        };
      },
    );

    return c.json(result);
  });

  // ── GET /api/organization/current ────────────────────────────────────────
  app.get("/api/organization/current", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    if (!ctx.activeOrganization)
      return c.json({ error: "Organization not found" }, 404);
    return c.json(ctx.activeOrganization);
  });

  // ── PUT /api/organization/update-metadata ────────────────────────────────
  app.put("/api/organization/update-metadata", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);
    const clientMutationId = requireIdempotencyKey(c);

    const body = await c.req.json().catch(() => ({}));
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const companyName = str(body.companyName).trim();
    if (!companyName) return c.json({ error: "Company name is required" }, 400);

    const nextGemiOffice =
      str(body.gemiOffice) || str(body.taxOffice) || org.gemiOffice || org.taxOffice;
    const legacyTaxOffice =
      str(body.taxOffice) || str(body.gemiOffice) || org.taxOffice || org.gemiOffice;

    const metadata = {
      companyName,
      taxId: str(body.taxId),
      gemiNumber: str(body.gemiNumber),
      gemiOffice: nextGemiOffice,
      taxOffice: legacyTaxOffice,
      // Once an owner edits the details manually the org is user-managed, no
      // longer registry-locked (but we keep the GEMI source tag for display).
      registryManaged: false,
      ...(org.registrySource === "gemi" ? { registrySource: "gemi" } : {}),
      businessProfession: str(body.businessProfession),
      street: str(body.street),
      streetNumber: str(body.streetNumber),
      city: str(body.city),
      postalCode: str(body.postalCode),
      region: str(body.region),
    };

    const result = await runOrgRawMutation(
      {
        pool,
        organizationId: org.id,
        operationName: "organization.updateMetadata",
        clientMutationId,
        request: body,
        actorUserId: ctx.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ client }) => {
        await client.query(
          'UPDATE "organization" SET "name" = $1, "metadata" = $2 WHERE "id" = $3',
          [companyName || org.name, JSON.stringify(metadata), org.id],
        );
        return {
          result: { success: true },
          entityKinds: ["organization"],
          touchedSyncIds: [`organization:${org.id}`],
        };
      },
    );
    return c.json(result);
  });

  // ── DELETE /api/organization/delete-with-data ────────────────────────────
  app.delete("/api/organization/delete-with-data", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);
    const clientMutationId = requireIdempotencyKey(c);

    await runOrgRawMutation(
      {
        pool,
        organizationId: org.id,
        operationName: "organization.deleteWithData",
        clientMutationId,
        request: { organizationId: org.id },
        actorUserId: ctx.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ client }) => {
        await deleteOrganizationData(pool, org.id, client);
        return {
          result: { businessDataDeleted: true },
          entityKinds: ["organization"],
          touchedSyncIds: [`organization:${org.id}`],
        };
      },
    );
    await auth.api.deleteOrganization({
      headers,
      body: { organizationId: org.id },
    });

    const remaining = (await auth.api
      .listOrganizations({ headers })
      .catch(() => [])) as Array<{ id?: string }>;
    if (remaining[0]?.id) {
      await auth.api
        .setActiveOrganization({
          headers,
          body: { organizationId: remaining[0].id },
        })
        .catch(() => undefined);
    }
    return c.json({ success: true, remainingOrganizations: remaining.length });
  });

  // ── GET /api/organization/export-data ────────────────────────────────────
  // Full org snapshot (every backupable org-scoped table). Owner-only.
  app.get("/api/organization/export-data", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);

    const tables = await exportOrganizationData(pool, org.id);
    return c.json({
      version: 2,
      exportedAt: Date.now(),
      organizationId: org.id,
      organizationName: org.name,
      tables,
    });
  });

  // ── DELETE /api/organization/data ────────────────────────────────────────
  // Wipe ALL business data but keep the org + its settings. Owner-only.
  app.delete("/api/organization/data", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);
    const clientMutationId = requireIdempotencyKey(c);

    const result = await runOrgRawMutation(
      {
        pool,
        organizationId: org.id,
        operationName: "organization.clearData",
        clientMutationId,
        request: { keepSettings: true },
        actorUserId: ctx.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ client }) => {
        await clearOrganizationData(pool, org.id, {
          keepSettings: true,
          transactionClient: client,
        });
        return {
          result: { success: true },
          entityKinds: ["organization_data"],
          touchedSyncIds: [`organization:${org.id}:data`],
        };
      },
    );
    return c.json(result);
  });

  // ── POST /api/organization/import-analyze ────────────────────────────────
  // Phase 1: classify a backup against the org (adds / identical / conflicts)
  // without writing anything. Owner-only.
  app.post("/api/organization/import-analyze", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);

    const body = (await c.req.json().catch(() => null)) as {
      tables?: OrganizationBackupTables;
    } | null;
    if (!body || typeof body.tables !== "object" || body.tables === null) {
      return c.json({ error: "Invalid backup payload" }, 400);
    }

    const analysis = await analyzeImport(pool, org.id, body.tables);
    return c.json(analysis);
  });

  // ── POST /api/organization/import-apply ──────────────────────────────────
  // Phase 2: additively merge a backup using the user's conflict decisions.
  // Owner-only.
  app.post("/api/organization/import-apply", async (c) => {
    const { auth, pool, db, headers } = parts(c);
    const ctx = await resolveUserContext(auth, pool, db, headers);
    if (!ctx) return c.json({ error: "Not authenticated" }, 401);
    const org = ctx.activeOrganization;
    if (!org) return c.json({ error: "Organization not found" }, 404);
    bindOrganizationContext(c, org.id);
    if (org.role !== "owner") return c.json({ error: "Forbidden" }, 403);
    const clientMutationId = requireIdempotencyKey(c);

    const body = (await c.req.json().catch(() => null)) as {
      tables?: OrganizationBackupTables;
      decisions?: ImportDecisionMap;
    } | null;
    if (!body || typeof body.tables !== "object" || body.tables === null) {
      return c.json({ error: "Invalid backup payload" }, 400);
    }

    const result = await runOrgRawMutation(
      {
        pool,
        organizationId: org.id,
        operationName: "organization.importApply",
        clientMutationId,
        request: body,
        actorUserId: ctx.user.id,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ client }) => ({
        result: await applyImport(
          pool,
          org.id,
          body.tables!,
          body.decisions ?? {},
          client,
        ),
        entityKinds: ["organization_import"],
        touchedSyncIds: [`organization:${org.id}:import`],
      }),
    );
    return c.json({ success: true, ...result });
  });

  // ── POST /api/signup/check-reset-limit ───────────────────────────────────
  app.post("/api/signup/check-reset-limit", async (c) => {
    const { db } = parts(c);
    const body = await c.req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return c.json({ error: "Valid email is required" }, 400);
    }

    const ip =
      (c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || "")
        .split(",")[0]
        ?.trim() || undefined;

    const cutoff = Date.now() - RESET_WINDOW_MS;
    const recent = await db
      .select({ id: resetAttempts.id })
      .from(resetAttempts)
      .where(
        and(
          eq(resetAttempts.email, email),
          gt(resetAttempts.attemptedAt, cutoff),
        ),
      );

    if (recent.length >= RESET_MAX_ATTEMPTS) {
      return c.json(
        { error: "too_many_reset_attempts", retryAfterMs: RESET_WINDOW_MS },
        429,
      );
    }

    await db
      .insert(resetAttempts)
      .values({ email, attemptedAt: Date.now(), ipAddress: ip });

    return c.json({
      success: true,
      remaining: RESET_MAX_ATTEMPTS - recent.length - 1,
    });
  });
}
