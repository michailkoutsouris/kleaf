import type { LocalDb, LocalPool } from "../local/database";

/** Where a change came from; History shows it in place of a person. */
export type ChangeSource = "desktop" | "browser" | `mcp:${string}`;

/**
 * The fixed local owner every local-service call runs as: one constant
 * organization per business file and no user (user-id columns stay null).
 */
export interface LocalSession {
  organizationId: string;
  userId: null;
  changeSource: ChangeSource;
  /** The business time zone (settings), read for each call: what "today" and this month mean. */
  timeZone: string;
  /** The business date now, by the service's clock: the day an agent grant's daily change count belongs to. */
  today: string;
  /** What each agent grant's client last reported this run, by grant id: a display label, never written to the file. */
  agentLabels?: ReadonlyMap<string, string>;
  /** When each grant's agent last called, this run of the app. */
  agentLastUsed?: ReadonlyMap<string, number>;
  /** The bridges attached this moment, counted by token hash. */
  agentConnections?: ReadonlyMap<string, number>;
}

export interface LocalRpcCtx {
  /** Read connection: sees committed data only and refuses writes. */
  db: LocalDb;
  /** Write transactions; refused unless the registry classifies the call as a mutation. */
  pool: LocalPool;
  session: LocalSession;
  args: Record<string, any>;
}

export type LocalRpcHandler = (ctx: LocalRpcCtx) => Promise<unknown>;
