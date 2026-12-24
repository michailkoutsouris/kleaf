// Agent access to the open business file (spec stories 125-134, #81): checking
// a grant's token, the per-grant rate limit, and what this run of the app knows
// about each grant's agent (its client's label, its last call, the bridges
// attached), which the grants list shows and the business file never stores,
// apart from the last call's time, saved at most once a minute. The grants
// themselves are routes/agentGrants.ts; the service (service.ts) exposes these
// as authorizeAgent, agentConnected and noteAgentChange.
import { createHash } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";

import { RpcError } from "../lib/rpc-error";
import { agentChangeSource, type ChangeSource } from "../../../src/shared/agent-access";
import type { LocalDb } from "./database";
import { agentGrants } from "./schema";
import { MINUTE_MS } from "../../../src/shared/business-dates";

/** How many tool calls each agent grant may make in any minute; the local service refuses the rest. */
export const AGENT_CALLS_PER_MINUTE = 60;


/** How often an agent's last call is saved to the business file; the window shows the exact time from memory. */
const LAST_USED_SAVE_MS = MINUTE_MS;

/** The longest client label kept: it is only shown, so a long one is cut rather than refused. */
const CLIENT_LABEL_MAX = 200;

/** The hash a grant's token is found by; the token itself is never stored. */
export const agentTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/** What this run knows about each grant's agent, beyond the business file. */
export type AgentActivity = {
  /** What each grant's client last reported about itself, by grant id: a display label only. */
  labels: ReadonlyMap<string, string>;
  /** When each grant's agent last called, by grant id. */
  lastUsed: ReadonlyMap<string, number>;
  /** The bridges attached this moment, counted by the hash of the token each gave. */
  connections: ReadonlyMap<string, number>;
};

type OpenFile = { reader: LocalDb; write: (work: (writer: LocalDb) => Promise<void>) => Promise<void> };

/**
 * One run's agent access. `announce` tells every window the grants list
 * changed (an agent attached, called or left); `callsPerMinute` raises the
 * rate limit for tests.
 */
export function createAgentAccess({
  now,
  callsPerMinute = AGENT_CALLS_PER_MINUTE,
  announce,
}: {
  now: () => Date;
  callsPerMinute?: number;
  announce: (changeSource: ChangeSource) => void;
}) {
  /** Each grant's calls in the last minute. A refused call waits for nothing, so one grant at its limit slows no other caller. */
  const calls = new Map<string, number[]>();
  const labels = new Map<string, string>();
  const lastUsed = new Map<string, number>();
  const connections = new Map<string, number>();

  function limit(grantId: string) {
    const at = now().getTime();
    const recent = (calls.get(grantId) ?? []).filter((time) => time > at - MINUTE_MS);
    calls.set(grantId, recent);
    if (recent.length >= callsPerMinute) {
      const seconds = Math.ceil((recent[0]! + MINUTE_MS - at) / 1000);
      throw new RpcError({
        status: 429,
        code: "RATE_LIMITED",
        message:
          `kleaf allows an agent ${callsPerMinute} requests a minute, and this agent has made them. ` +
          `Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`,
        details: { retryAfterSeconds: seconds },
      });
    }
    recent.push(at);
  }

  return {
    activity: { labels, lastUsed, connections } satisfies AgentActivity,

    /**
     * The grant `token` belongs to and the change source its calls carry
     * ("mcp:<agent name>"). A missing, unknown or revoked token is
     * AGENT_GRANT_REFUSED, so revoking a grant or opening another business
     * file cuts its agent off at the next call; past the rate limit it is
     * RATE_LIMITED. `stillOpen` says whether the file is still the one the
     * call started on (a lock may come while it reads).
     */
    async authorize(file: OpenFile, stillOpen: () => boolean, token: string, clientLabel?: string | null) {
      const [grant] = token
        ? await file.reader
            .select()
            .from(agentGrants)
            .where(and(eq(agentGrants.tokenHash, agentTokenHash(token)), isNull(agentGrants.revokedAt)))
            .limit(1)
        : [];
      if (!stillOpen()) throw new RpcError({ status: 423, code: "LOCKED", message: "kleaf is locked." });
      if (!grant) {
        throw new RpcError({
          status: 403,
          code: "AGENT_GRANT_REFUSED",
          message: token
            ? "kleaf refused this agent: its grant was revoked or belongs to another business file."
            : "kleaf refused this agent: it gave no grant token. Create an agent grant in kleaf and give the agent its token as KLEAF_GRANT.",
          details: { why: token ? "unknown" : "no_token" },
        });
      }
      if (!grant.enabled) {
        throw new RpcError({
          status: 403,
          code: "AGENT_GRANT_REFUSED",
          message: "kleaf refused this agent: its grant is paused. The person who runs kleaf can switch it back on in Settings > Agents.",
          details: { why: "paused" },
        });
      }
      limit(grant.publicId);
      const usedAt = now().getTime();
      lastUsed.set(grant.publicId, usedAt);
      // The time of the last call outlasts a restart: saved at most once a minute, the rest in memory.
      if (grant.lastUsedAt == null || usedAt - grant.lastUsedAt >= LAST_USED_SAVE_MS) {
        await file.write(async (writer) => {
          await writer.update(agentGrants).set({ lastUsedAt: usedAt }).where(eq(agentGrants.publicId, grant.publicId));
        });
      }
      const label = clientLabel?.replace(/\s+/g, " ").trim().slice(0, CLIENT_LABEL_MAX);
      if (label) labels.set(grant.publicId, label);
      const changeSource = agentChangeSource(grant.agentName);
      // Every call refreshes the grants list on screen: the top bar says which agent was used and when.
      announce(changeSource);
      return {
        grantId: grant.publicId,
        changeSource,
        canRead: grant.canRead,
        canChange: grant.canChange,
        canSeePrices: grant.canSeePrices,
        areas: grant.areas,
      };
    },

    /** A bridge attached with `token`: its agent shows as connected until what this returns is called. */
    connected(token: string): () => void {
      const key = agentTokenHash(token);
      const count = (change: number) => {
        const attached = (connections.get(key) ?? 0) + change;
        if (attached > 0) connections.set(key, attached);
        else connections.delete(key);
        announce("desktop");
      };
      count(1);
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        count(-1);
      };
    },

    /** Counts a change the agent of `grantId` made on the business date `today`, for the day and in all. */
    async noteChange(writer: LocalDb, grantId: string, today: string) {
      await writer
        .update(agentGrants)
        .set({
          changesThatDay: sql`case when ${agentGrants.changesOn} = ${today} then ${agentGrants.changesThatDay} + 1 else 1 end`,
          changesOn: today,
          changesTotal: sql`${agentGrants.changesTotal} + 1`,
        })
        .where(eq(agentGrants.publicId, grantId));
      announce("desktop");
    },
  };
}
