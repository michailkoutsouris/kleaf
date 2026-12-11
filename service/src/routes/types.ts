import type { AgentActivity } from "../local/agents";
import type { LocalDb, LocalPool } from "../local/database";
import type { ChangeSource } from "../../../src/shared/agent-access";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import type { RpcParsedArgs } from "../validation";

export type { ChangeSource };

/** Every local-service call runs as the business file's owner; History records where it came from. */
export interface LocalSession {
  changeSource: ChangeSource;
  /** The business time zone (settings), read for each call: what "today" and this month mean. */
  timeZone: string;
  /** The business date now in `timeZone`: what every module calls today. */
  today: string;
  /** The business country (its preset's key): a phone typed without its country code is read in it. */
  businessCountry: string;
  /** What this run knows about each agent grant's agent (the grants list shows it). */
  agents: AgentActivity;
  /** The History entries this call wrote, in order; dispatch announces the committed ones with the change. */
  logged?: LoggedChange[];
}

/** A History entry as a change announcement carries it: enough to word a notice. */
export type LoggedChange = { id: string; action: string; entityType: string; entityLabel: string | null };

/** A call's context; `Args` is what its RPC's schema parsed (any plain object for a helper shared by several). */
export interface LocalRpcCtx<Args = Record<string, any>> {
  /** Read connection: sees committed data only and refuses writes. */
  db: LocalDb;
  /** Write transactions; refused unless the registry classifies the call as a mutation. */
  pool: LocalPool;
  session: LocalSession;
  args: Args;
}

// `any`: the registry holds handlers for every schema.
export type LocalRpcHandler = (ctx: LocalRpcCtx<any>) => Promise<unknown>;

/** A module's share of what each RPC is bound to (handler or argument schema): only catalogue names fit. */
export type RpcTable<T> = { [Name in RpcName]?: T };

/**
 * Declares the handler of the RPC `name`: its args are what that RPC's schema
 * parsed, and its return type is inferred, so the window reads each RPC's
 * response type.
 */
export const defineHandler = <Name extends RpcName, T>(_name: Name, run: (ctx: LocalRpcCtx<RpcParsedArgs<Name>>) => Promise<T>) => run;
