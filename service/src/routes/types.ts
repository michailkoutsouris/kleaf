import type { LocalDb, LocalPool } from "../local/database";
import type { ChangeSource } from "../../../src/shared/agent-access";
import type { RpcName } from "../../../src/shared/rpc-catalogue";

export type { ChangeSource };

/** Every local-service call runs as the business file's owner; History records where it came from. */
export interface LocalSession {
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
  /** The History entries this call wrote, in order; dispatch announces the committed ones with the change. */
  logged?: LoggedChange[];
}

/** A History entry as a change announcement carries it: enough to word a notice. */
export type LoggedChange = { id: string; action: string; entityType: string; entityLabel: string | null };

export interface LocalRpcCtx {
  /** Read connection: sees committed data only and refuses writes. */
  db: LocalDb;
  /** Write transactions; refused unless the registry classifies the call as a mutation. */
  pool: LocalPool;
  session: LocalSession;
  args: Record<string, any>;
}

export type LocalRpcHandler = (ctx: LocalRpcCtx) => Promise<unknown>;

/** A module's share of what each RPC is bound to (handler or argument schema): only catalogue names fit. */
export type RpcTable<T> = { [Name in RpcName]?: T };

/** Declares a handler with its return type inferred, so the window can read each RPC's response type. */
export const defineHandler = <T>(run: (ctx: LocalRpcCtx) => Promise<T>) => run;
