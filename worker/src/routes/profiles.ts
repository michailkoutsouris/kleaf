import { and, eq, sql } from "drizzle-orm";
import { createPool } from "../db/client";
import { profiles } from "../db/schema";
import {
  buildUserContextResponse,
  resolveUserContext,
} from "../lib/orgContext";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runUserMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { queueR2CleanupIntent } from "../lib/r2-cleanup";
import type { RpcHandler } from "./types";

const THEMES = new Set(["light", "dark", "system"]);
const LANGS = new Set(["el", "en"]);
const RADII = new Set(["rounded", "sharp"]);

function preferenceResponse(row: typeof profiles.$inferSelect | undefined) {
  return {
    theme: row?.theme || "light",
    language: row?.language || "el",
    borderRadius: row?.borderRadius || "rounded",
    pinnedOperations: row?.pinnedOperations || [],
    version: Number(row?.version ?? 0),
    updatedAt: Number(row?.updatedAt ?? row?.createdAt ?? 0),
  };
}

// Sets the signed-in user's own avatar: profiles.avatarKey + Better Auth
// user.image. Port of convex/profiles.ts updateOwnAvatar (R2 instead of _storage).
const updateOwnAvatar: RpcHandler = async ({ env, session, args, pool }) => {
  const userId = session.userId;
  const nextKey = args.storageId ? String(args.storageId) : null;
  const avatarUrl = nextKey ? `/api/files/${nextKey}` : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runUserMutation(
      {
        pool: activePool,
        userId,
        operationName: "profiles.updateOwnAvatar",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: [
            {
              kind: "r2.deleteSupersededObject",
              delivery: "transactional-outbox",
            },
          ],
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "profiles", publicId: userId },
          { table: "user", publicId: userId },
        ]);
        const findCurrent = async () =>
          (
            await tx
              .select()
              .from(profiles)
              .where(eq(profiles.userId, userId))
              .limit(1)
          )[0] ?? null;
        const existing = await findCurrent();
        const now = Date.now();
        if (existing) {
          const updated = await tx
            .update(profiles)
            .set({
              avatarKey: nextKey,
              version: atomicVersionIncrement(profiles.version),
              updatedAt: now,
              updatedByUserId: userId,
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
              loadCurrent: findCurrent,
              safeCurrent: (row) => ({
                avatarUrl: row.avatarKey ? `/api/files/${row.avatarKey}` : null,
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
        } else if (nextKey) {
          await tx.insert(profiles).values({
            userId,
            avatarKey: nextKey,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId }),
          });
        }
        await tx.execute(
          sql`UPDATE "user" SET "image" = ${avatarUrl} WHERE "id" = ${userId}`,
        );
        if (existing?.avatarKey && existing.avatarKey !== nextKey) {
          await queueR2CleanupIntent(tx, {
            scopeType: "user",
            scopeId: userId,
            objectKey: existing.avatarKey,
            clientMutationId: String(args.clientMutationId),
            actorUserId: userId,
          });
        }
        return { result: { avatarUrl, version: (await findCurrent())?.version ?? 0 } };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

// The signed-in user's visual preferences (port of convex/profiles.getPreferences).
const getPreferences: RpcHandler = async ({ db, session }) => {
  const row = (await db.select().from(profiles).where(eq(profiles.userId, session.userId)).limit(1))[0];
  return preferenceResponse(row);
};

// Persists the signed-in user's own visual preferences (theme / language /
// borderRadius / pinnedOperations). Port of convex/profiles.updatePreferences.
// Any org member may set their own preferences, so this is intentionally NOT a
// write-gated mutation (not in `profileMutations`). Queued + retried by the
// client, so it is idempotent via the clientMutationId receipt.
const updatePreferences: RpcHandler = async ({ env, pool, session, args }) => {
  const { userId } = session;
  const patch: {
    theme?: string;
    language?: string;
    borderRadius?: string;
    pinnedOperations?: string[];
  } = {};
  if (typeof args.theme === "string" && THEMES.has(args.theme.trim()))
    patch.theme = args.theme.trim();
  if (typeof args.language === "string" && LANGS.has(args.language.trim()))
    patch.language = args.language.trim();
  if (typeof args.borderRadius === "string" && RADII.has(args.borderRadius.trim()))
    patch.borderRadius = args.borderRadius.trim();
  if (Array.isArray(args.pinnedOperations))
    patch.pinnedOperations = args.pinnedOperations.map(String);

  const activePool = pool ?? createPool(env);
  try {
    return await runUserMutation(
      {
        pool: activePool,
        userId,
        operationName: "profiles.updatePreferences",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "profiles", publicId: userId },
        ]);
        const now = Date.now();
        const findCurrent = async () => (
          await tx
            .select()
            .from(profiles)
            .where(eq(profiles.userId, userId))
            .limit(1)
        )[0] ?? null;
        const existing = await findCurrent();
        if (existing) {
          const updated = await tx
            .update(profiles)
            .set({
              ...patch,
              version: atomicVersionIncrement(profiles.version),
              updatedByUserId: userId,
              updatedAt: now,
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
              loadCurrent: findCurrent,
              safeCurrent: preferenceResponse,
            });
          }
        } else {
          await tx.insert(profiles).values({
            userId,
            ...patch,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId }),
          });
        }

        return { result: preferenceResponse((await findCurrent()) ?? undefined) };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

// The signed-in user's full auth/org bootstrap (identity + memberships + active
// org + visual prefs). Same payload as `GET /api/user/context`; the SPA calls
// this RPC first on auth resolution and falls back to the REST route. Returns
// null when unauthenticated. Reuses the per-request pool (`auth` is bound to it).
const getBootstrap: RpcHandler = async ({ db, env, auth, headers, pool }) => {
  const ownsPool = !pool;
  const activePool = pool ?? createPool(env);
  try {
    const ctx = await resolveUserContext(auth, activePool, db, headers);
    return ctx ? buildUserContextResponse(ctx) : null;
  } finally {
    if (ownsPool) await activePool.end().catch(() => undefined);
  }
};

export const profileHandlers: Record<string, RpcHandler> = {
  "profiles.updateOwnAvatar": updateOwnAvatar,
  "profiles.getPreferences": getPreferences,
  "profiles.updatePreferences": updatePreferences,
  "profiles.getBootstrap": getBootstrap,
};

export const profileMutations = ["profiles.updateOwnAvatar"];
