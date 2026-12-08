// Agent grants (spec stories 125-134, #81): permissions, created in the app, for a
// named AI agent to work through the local connector. A grant's switches say what
// its agent may do (local/agent-policy.ts enforces them). A grant's token is shown
// once and only its SHA-256 is stored, so revoking the grant or opening another
// business file cuts the agent off. Grants are access settings, not records:
// they are not in History.
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import type { LocalDb } from "../local/database";
import { runOrgMutation } from "../local/mutations";
import { agentGrants } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcHandler as RpcHandler } from "./types";

type GrantRow = typeof agentGrants.$inferSelect;

/** The hash a grant's token is found by; the token itself is never stored. */
export const agentTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

type GrantActivity = {
  agentLabels?: ReadonlyMap<string, string>;
  agentLastUsed?: ReadonlyMap<string, number>;
  agentConnections?: ReadonlyMap<string, number>;
};

/** A grant as the window shows it; `today` is the date in the business's time zone. */
const mapGrant = (row: GrantRow, today: string, activity: GrantActivity = {}) => ({
  id: row.publicId,
  agentName: row.agentName,
  icon: row.icon ?? null,
  clientLabel: activity.agentLabels?.get(row.publicId) ?? null,
  // This run's exact time, else the one saved to the file (at most a minute older than the call).
  lastUsedAt: activity.agentLastUsed?.get(row.publicId) ?? row.lastUsedAt ?? null,
  /** A bridge with this grant's token is attached to the app this moment. */
  connected: (activity.agentConnections?.get(row.tokenHash) ?? 0) > 0,
  createdAt: new Date(row.createdAt).toISOString(),
  enabled: row.enabled,
  canRead: row.canRead,
  canChange: row.canChange,
  canSeePrices: row.canSeePrices,
  areas: row.areas,
  changesToday: row.changesOn === today ? row.changesThatDay : 0,
  changesTotal: row.changesTotal,
});

/** The switches in `args`, each only when it was sent. */
const permissionsIn = (args: Record<string, unknown>) =>
  Object.fromEntries(
    (["enabled", "canRead", "canChange", "canSeePrices", "areas"] as const)
      .filter((name) => args[name] !== undefined)
      .map((name) => [name, args[name]]),
  ) as Partial<Pick<GrantRow, "enabled" | "canRead" | "canChange" | "canSeePrices" | "areas">>;

const POLICY = { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } as const;

const getGrant = async (db: LocalDb, orgId: string, publicId: string) =>
  (
    await db
      .select()
      .from(agentGrants)
      .where(and(eq(agentGrants.organizationId, orgId), eq(agentGrants.publicId, publicId)))
      .limit(1)
  )[0] ?? null;

/** The grants that still work, oldest first. */
const listGrants: RpcHandler = async ({ db, session }) =>
  (
    await db
      .select()
      .from(agentGrants)
      .where(and(eq(agentGrants.organizationId, session.organizationId), isNull(agentGrants.revokedAt)))
      .orderBy(asc(agentGrants.createdAt), asc(agentGrants.agentName))
  ).map((row) => mapGrant(row, session.today, session));

/**
 * Creates a grant for the named agent and returns it with its token, the only
 * time the token is shown. A repeated client mutation id returns the grant
 * without a token: the receipt keeps the grant, never the token.
 */
const createGrant: RpcHandler = async ({ pool, session, args }) => {
  // One line: the name becomes the change source "mcp:<agent name>".
  const agentName = String(args.agentName ?? "").replace(/\s+/g, " ").trim();
  if (!agentName) throw new HttpError(400, "Name the agent.");
  const token = `kleaf_${randomBytes(32).toString("base64url")}`;
  let created = false;
  const grant = await runOrgMutation(
    {
      pool,
      organizationId: session.organizationId,
      operationName: "agentGrants.createGrant",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: POLICY,
    },
    async ({ tx }) => {
      const publicId = await allocatePublicId(
        "agentGrants",
        async (candidate) => (await getGrant(tx, session.organizationId, candidate)) !== null,
      );
      const [row] = await tx
        .insert(agentGrants)
        .values({
          organizationId: session.organizationId,
          publicId,
          agentName,
          icon: (args.icon as string | null | undefined) ?? null,
          tokenHash: agentTokenHash(token),
          createdAt: Date.now(),
          ...permissionsIn(args),
        })
        .returning();
      created = true;
      return { result: mapGrant(row!, session.today), entityKinds: ["agentGrants"], touchedSyncIds: [publicId] };
    },
  );
  return created ? { ...grant, token } : grant;
};

/** Changes a grant's switches and limits: the agent's next call follows them. */
const updateGrant: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation(
    {
      pool,
      organizationId: session.organizationId,
      operationName: "agentGrants.updateGrant",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: POLICY,
    },
    async ({ tx }) => {
      const publicId = normalizePublicId(String(args.id));
      const grant = await getGrant(tx, session.organizationId, publicId);
      if (!grant || grant.revokedAt != null) throw new HttpError(404, "Agent grant not found");
      const [row] = await tx
        .update(agentGrants)
        .set({ ...permissionsIn(args), updatedAt: Date.now() })
        .where(eq(agentGrants.id, grant.id))
        .returning();
      return {
        result: mapGrant(row!, session.today, session),
        entityKinds: ["agentGrants"],
        touchedSyncIds: [publicId],
      };
    },
  );

/** Revokes a grant: the agent's next call is refused. Revoking it again changes nothing. */
const revokeGrant: RpcHandler = async ({ pool, session, args }) =>
  runOrgMutation(
    {
      pool,
      organizationId: session.organizationId,
      operationName: "agentGrants.revokeGrant",
      clientMutationId: String(args.clientMutationId ?? ""),
      request: args,
      deviceId: args.deviceId,
      actorUserId: session.userId,
      policy: POLICY,
    },
    async ({ tx }) => {
      const publicId = normalizePublicId(String(args.id));
      const grant = await getGrant(tx, session.organizationId, publicId);
      if (!grant) throw new HttpError(404, "Agent grant not found");
      if (grant.revokedAt == null) {
        const now = Date.now();
        await tx.update(agentGrants).set({ revokedAt: now, updatedAt: now }).where(eq(agentGrants.id, grant.id));
      }
      return { result: { id: publicId, revoked: true }, entityKinds: ["agentGrants"], touchedSyncIds: [publicId] };
    },
  );

export const agentGrantHandlers: Record<string, RpcHandler> = {
  "agentGrants.listGrants": listGrants,
  "agentGrants.createGrant": createGrant,
  "agentGrants.updateGrant": updateGrant,
  "agentGrants.revokeGrant": revokeGrant,
};

export const agentGrantMutations = ["agentGrants.createGrant", "agentGrants.updateGrant", "agentGrants.revokeGrant"];
