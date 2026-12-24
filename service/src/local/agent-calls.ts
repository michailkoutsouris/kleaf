// One call of an agent on its way to the local service's dispatch and back: what its grant allows,
// its arguments checked and worded for an agent, and the answer in the form its grant may see.
// The tools (agent-tools.ts) and the changes (agent-changes.ts) reach records only through here.
import { HttpError, isRpcError, RpcError } from "../lib/rpc-error";
import type { ChangeSource, LoggedChange } from "../routes/types";
import type { NotAllowedDetails } from "../../../src/shared/errors";
import { rpcEntry, RPC_NAMES } from "../../../src/shared/rpc-catalogue";
import { agentSchema, argumentProblems, badArguments, describeArguments, fieldPaths, moneyArguments, repeatedLines, similar, unknownArguments, unknownField, writtenIn } from "./agent-arguments";
import { hasHidden, isHidden, operationPolicy, refusal, withoutMoney, type AgentPermissions } from "./agent-policy";
import { idsOnly, readable } from "./agent-records";

/** A grant as its agent's call carries it, with the time zone the call's moments are told in. */
export type AgentGrant = AgentPermissions & { grantId: string; changeSource: ChangeSource; timeZone: string };
export type Row = Record<string, unknown>;

/** What the agent tools need of the local service. */
export type AgentDispatch = {
  authorizeAgent(token: string, clientLabel?: string | null): Promise<Omit<AgentGrant, "timeZone">>;
  /** Runs an RPC. With `check` nothing is saved; `logged` is filled with the History entries it wrote. */
  dispatch(name: string, args: unknown, changeSource: ChangeSource, options?: { check?: boolean; logged?: LoggedChange[] }): Promise<unknown>;
  /** The change of `operation` an earlier call saved under an identity that starts with `start`, with its answer and whether it wrote in History. */
  changeSavedAs(operation: string, start: string): Promise<{ clientMutationId: string; result: unknown; logged: boolean } | null>;
  noteAgentChange(grantId: string): Promise<void>;
  businessNow(): Promise<{ now: string; today: string; timeZone: string; currency: string | null; country: string | null }>;
};

export const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const refuse = (message: string, details: NotAllowedDetails) => new RpcError({ status: 403, code: "AGENT_NOT_ALLOWED", message, details });

/** The refusal of a money field this grant cannot see. */
export const pricesOff = (message: string) => refuse(message, { why: "prices_off" });

/** Every operation this grant allows, by name. */
export const operationsOf = (grant: AgentGrant) =>
  [...RPC_NAMES].sort().flatMap((operation) => {
    const policy = operationPolicy(operation);
    return policy && !refusal(grant, policy) ? [{ operation, ...policy }] : [];
  });

/** The policy of `operation` for this grant; throws with the reason when the grant does not allow it. */
export function allowed(grant: AgentGrant, operation: string, kind?: "read" | "change") {
  const policy = operationPolicy(operation);
  if (!policy) {
    if (rpcEntry(operation)) throw refuse(`No agent may use ${operation}.`, { why: "never_for_agents" });
    throw new RpcError({
      status: 404,
      code: "RPC_NOT_FOUND",
      message: `There is no operation named ${JSON.stringify(operation)}.`,
      details: { didYouMean: similar(operation, operationsOf(grant).map((one) => one.operation)) },
    });
  }
  if (kind && policy.kind !== kind) {
    const tool = policy.kind === "read" ? "read_records" : "change_records";
    throw refuse(`${operation} ${policy.kind === "read" ? "reads" : "changes"} records: use ${tool}.`, { why: "wrong_tool", tool });
  }
  const refused = refusal(grant, policy);
  if (refused) throw refuse(`${operation} is off for you: ${refused.message.replace(/^T/, "t")}`, refused.details);
  return policy;
}

/** An argument problem of `operation`, with what the operation takes, so that the agent need not look it up. */
export function explained(error: RpcError, operation: string, grant: AgentGrant) {
  const { fields = [] } = (error.details ?? {}) as { fields?: [] };
  return new RpcError({
    status: 400,
    code: "VALIDATION_ERROR",
    message: error.message,
    details: { fields, arguments: describeArguments(agentSchema(operation), 0, grant.canSeePrices) },
  });
}

/** What a refusal says that is the call's own or kleaf's rule, never what a record holds. */
const OWN_WORDS = new Set(["record", "to", "line", "lot", "serial", "days", "max"]);
const IS_ID = /^[A-Z]{3}-[A-Z0-9]{8}$/;

/**
 * A refusal of the service as a grant that may not read is told it: without what it says of the
 * records (an item's name, how many are left, the status one is in, why someone is off). A value
 * the call sent is left out like any other, for keeping it would tell the agent that it guessed right.
 */
function withoutRecords(error: RpcError) {
  if (error.is("STAFF_CLOSED")) return new RpcError({ status: error.status, code: "STAFF_CLOSED", message: error.message });
  if (error.is("STATUS_CHANGE_REFUSED")) {
    // A new record has no status yet: where it may start is the same for all of them.
    return error.details?.from == null ? error : new RpcError({ status: error.status, code: "STATUS_CHANGE_REFUSED", message: error.key!, params: { ...error.params, from: "…" } });
  }
  if (!error.is("HTTP_ERROR") || !error.params) return error;
  const params = Object.entries(error.params).map(([name, value]) => [name, OWN_WORDS.has(name) || IS_ID.test(String(value)) ? value : "…"]);
  return new HttpError(error.status, error.key!, Object.fromEntries(params));
}

/** What a refusal names of money, which a grant that sees no prices is not told. */
const AMOUNTS = ["paid", "total", "open"];
const withoutAmounts = (error: RpcError) =>
  error.is("HTTP_ERROR") && error.params && AMOUNTS.some((name) => name in error.params!)
    ? new HttpError(error.status, error.key!, Object.fromEntries(Object.entries(error.params).map(([name, value]) => [name, AMOUNTS.includes(name) ? "…" : value])))
    : error;

/** One dispatch in the grant's name. Its arguments are checked here first, so that a problem is worded for an agent. */
export async function send(service: AgentDispatch, grant: AgentGrant, operation: string, args: Row, options?: { check?: boolean; logged?: LoggedChange[] }) {
  const schema = agentSchema(operation);
  const problems = [...argumentProblems(schema, args), ...repeatedLines(schema, args)];
  if (problems.length) {
    // An amount the agent may not send is no mistake of its own: naming it as missing would only send it round in a circle.
    const money = grant.canSeePrices ? undefined : problems.find(({ field }) => moneyArguments(schema).own.includes(field) || isHidden(field.slice(field.lastIndexOf(".") + 1), null));
    throw money
      ? refuse(`${operation} needs ${money.field}, which is a price or an amount: this agent's grant does not allow seeing or setting prices.`, { why: "prices_off", whole: true })
      : explained(badArguments(problems), operation, grant);
  }
  try {
    return await service.dispatch(operation, args, grant.changeSource, options);
  } catch (error) {
    if (!isRpcError(error)) throw error;
    if (error.is("VALIDATION_ERROR")) throw explained(error, operation, grant);
    // The service names the text that is no id; an agent is told where it sent it.
    const misplaced = error.key === '"{{id}}" is not an id' ? writtenIn(args).filter(({ value }) => String(value).trim() === String(error.params!.id).trim()) : [];
    if (misplaced.length) {
      const problem = "is not an id: kleaf gives a record its id, three letters, a dash and eight letters or digits, such as CUS-1A2B3C4D";
      throw explained(badArguments(misplaced.map(({ path }) => ({ field: path, problem }))), operation, grant);
    }
    const told = grant.canSeePrices ? error : withoutAmounts(error);
    throw grant.canRead ? told : withoutRecords(told);
  }
}

/** Refuses arguments the operation does not have: its schema would drop them without a word. */
export function refuseUnknown(operation: string, grant: AgentGrant, args: Row, stored?: Row | null) {
  const schema = agentSchema(operation);
  const { windowOnly = [], agentSends = {} } = rpcEntry(operation)?.entry ?? {};
  // A record sent back as it was read carries fields the save does not take (a customer's name on a quote).
  const known = stored ? fieldPaths(stored) : new Set<string>();
  const unknown = unknownArguments(schema, args).filter((path) => !known.has(path.replace(/\[\d+\]/g, "[]")) && !(path in agentSends && args[path] === agentSends[path]));
  if (!unknown.length) return;
  const names = [...fieldPaths(describeArguments(schema, 0, grant.canSeePrices))].map((path) => path.slice(path.lastIndexOf(".") + 1).replace(/\?$/, ""));
  throw explained(
    badArguments(
      unknown.map((field) => {
        if (windowOnly.includes(field)) return { field, problem: "is set only in kleaf's own window" };
        if (field in agentSends) return { field, problem: `is always ${JSON.stringify(agentSends[field])} for an agent: the person does the rest in kleaf` };
        return unknownField(field, [...new Set(names)]);
      }),
    ),
    operation,
    grant,
  );
}

/** What an agent is shown of a record: no money unless the grant sees prices, in the form agents read. */
export const shownTo = (grant: AgentGrant, value: unknown) => readable(grant.canSeePrices ? value : withoutMoney(value), grant.timeZone);

/** An operation's answer as this grant may see it, and a note for what was left out of it. `check` says nothing was saved. */
export function shownAnswer(grant: AgentGrant, answer: unknown, check = false): { result: unknown; notes: string[] } {
  if (!grant.canRead) return { result: idsOnly(answer, check), notes: [`Only ids${check ? "" : " and versions"} are shown: reading records is off for you.`] };
  return { result: shownTo(grant, answer), notes: !grant.canSeePrices && hasHidden(answer) ? ["Money fields are left out: this grant does not see prices."] : [] };
}

export const missingRecord = (operation: string, id: unknown) =>
  new RpcError({ status: 404, code: "RECORD_NOT_FOUND", message: `${operation} found no record with the id ${JSON.stringify(id)}.`, details: { id: String(id) } });
