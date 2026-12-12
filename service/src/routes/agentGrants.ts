// Agent grants (spec stories 125-134, #81): permissions, created in the app, for a
// named AI agent to work through the local connector. A grant's switches say what
// its agent may do (local/agent-policy.ts enforces them). A grant's token is shown
// once and only its SHA-256 is stored, so revoking the grant or opening another
// business file cuts the agent off. Grants are access settings, not records:
// they are not in History.
import { randomBytes } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";

import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { runMutation } from "../local/mutations";
import { agentGrants, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { agentTokenHash } from "../local/agents";
import { defineHandler, type LocalRpcHandler as RpcHandler, type LocalSession, type RpcTable } from "./types";
import { recordNotFound } from "../local/entity-store";

type GrantRow = typeof agentGrants.$inferSelect;

/** A grant as the window shows it; `today` is the date in the business's time zone. */
const mapGrant = (row: GrantRow, { today, agents }: LocalSession) => ({
  id: row.publicId,
  agentName: row.agentName,
  icon: row.icon ?? null,
  clientLabel: agents.labels.get(row.publicId) ?? null,
  // This run's exact time, else the one saved to the file (at most a minute older than the call).
  lastUsedAt: agents.lastUsed.get(row.publicId) ?? row.lastUsedAt ?? null,
  /** A bridge with this grant's token is attached to the app this moment. */
  connected: (agents.connections.get(row.tokenHash) ?? 0) > 0,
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

/** The grants that still work, oldest first. */
const listGrants = defineHandler("agentGrants.listGrants", async ({ db, session }) =>
  (
    await db
      .select()
      .from(agentGrants)
      .where(and(isNull(agentGrants.revokedAt)))
      .orderBy(asc(agentGrants.createdAt), asc(agentGrants.agentName))
  ).map((row) => mapGrant(row, session)));

/**
 * Creates a grant for the named agent and returns it with its token, the only
 * time the token is shown. A repeated client mutation id returns the grant
 * without a token: the receipt keeps the grant, never the token.
 */
const createGrant = defineHandler("agentGrants.createGrant", async ({ pool, session, args }) => {
  // One line: the name becomes the change source "mcp:<agent name>".
  const agentName = String(args.agentName ?? "").replace(/\s+/g, " ").trim();
  if (!agentName) throw new HttpError(400, "Name the agent.");
  const token = `kleaf_${randomBytes(32).toString("base64url")}`;
  let created = false;
  const grant = await runMutation({ pool, args },
    async ({ tx }) => {
      const publicId = allocatePublicId(tx, "agentGrants");
      const [row] = await tx
        .insert(agentGrants)
        .values({
          publicId,
          agentName,
          icon: (args.icon as string | null | undefined) ?? null,
          tokenHash: agentTokenHash(token),
          ...createStamp(Date.now()),
          ...permissionsIn(args),
        })
        .returning();
      created = true;
      return { result: mapGrant(row!, session)};
    },
  );
  return created ? { ...grant, token } : grant;
});

/** Changes a grant's switches and limits: the agent's next call follows them. */
const updateGrant = defineHandler("agentGrants.updateGrant", async ({ pool, session, args }) =>
  runMutation({ pool, args },
    async ({ tx }) => {
      const publicId = normalizePublicId(String(args.id));
      const grant = tx.select().from(agentGrants).where(eq(agentGrants.publicId, publicId)).get();
      if (!grant || grant.revokedAt != null) throw recordNotFound("agent_grant");
      const [row] = await tx
        .update(agentGrants)
        .set({ ...permissionsIn(args), updatedAt: Date.now() })
        .where(eq(agentGrants.id, grant.id))
        .returning();
      return {
        result: mapGrant(row!, session),
      };
    },
  ));

/** Revokes a grant: the agent's next call is refused. Revoking it again changes nothing. */
const revokeGrant = defineHandler("agentGrants.revokeGrant", async ({ pool, args }) =>
  runMutation({ pool, args },
    async ({ tx }) => {
      const publicId = normalizePublicId(String(args.id));
      const grant = tx.select().from(agentGrants).where(eq(agentGrants.publicId, publicId)).get();
      if (!grant) throw recordNotFound("agent_grant");
      if (grant.revokedAt == null) {
        const now = Date.now();
        await tx.update(agentGrants).set({ revokedAt: now, updatedAt: now }).where(eq(agentGrants.id, grant.id));
      }
      return { result: { id: publicId, revoked: true } };
    },
  ));

export const agentGrantHandlers = {
  "agentGrants.listGrants": listGrants,
  "agentGrants.createGrant": createGrant,
  "agentGrants.updateGrant": updateGrant,
  "agentGrants.revokeGrant": revokeGrant,
} satisfies RpcTable<RpcHandler>;
