// The tools an agent grant allows, each a thin wrapper over the local service's dispatch with the
// grant's change source, so validation, the read/mutation classification and History attribution
// apply. No raw SQL, no file access. A grant's switches decide what its agent reaches
// (agent-policy.ts, #81), and every operation goes through the general tools; catalog search and
// the stock summary are list tools of their own (listTool). Every answer of rows is found, paged
// and kept short by agent-records.ts, with a note for whatever was left out, and every refusal
// leaves here as an RpcError that agent-errors.ts turns into what the agent is told.
import { toSnakeCase } from "drizzle-orm/casing";
import { createHash, randomUUID } from "node:crypto";

import { isRpcError, RpcError } from "../lib/rpc-error";
import type { RpcResult } from "../routes/registry";
import type { ChangeSource } from "../routes/types";
import { AGENT_AREAS } from "../../../src/shared/agent-access";
import { zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import type { NotAllowedDetails } from "../../../src/shared/errors";
import { SEARCH_FIELDS, searchKey } from "../../../src/shared/search";
import { rpcEntry, RPC_NAMES, type RpcName } from "../../../src/shared/rpc-catalogue";
import {
  agentSchema,
  argumentProblems,
  badArguments,
  describeArguments,
  fieldPaths,
  isMoment,
  lineArguments,
  moneyArguments,
  readInput,
  shapeOf,
  similar,
  unknownArguments,
  unknownField,
  zonedTimes,
  type ToolInput,
} from "./agent-arguments";
import { AGENT_GUIDE, AGENT_READING_GUIDE } from "./agent-guide";
import { changeNotes } from "./agent-notes";
import { OPERATION_WORDS, SEARCHABLE } from "./agent-operations";
import { hasHidden, isHidden, moneyFieldIn, operationPolicy, refusal, withoutMoney, type AgentPermissions } from "./agent-policy";
import { AGENT_ROW_CAP, changesBetween, isEmpty, listsIn, matchesQuery, pageOf, readable } from "./agent-records";

export interface AgentToolDef {
  name: string;
  title: string;
  description: string;
  /** JSON Schema for the tool's input, as MCP lists it; readInput checks a call against it. */
  input_schema: ToolInput;
  /** MCP tool annotations: hints for the agent's client, never a permission. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** The one RPC a list tool reads; the general tools name theirs in a call. */
  rpc?: string;
  /** Runs a call the grant's token was already checked for, with its input checked. */
  run: (service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) => Promise<Record<string, unknown>>;
}

const DEFAULT_ROWS = 20;
/** The longest search a tool takes. */
const QUERY_MAX = 200;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// A change may overwrite what a record held: the agent's client is told so, and may ask its person first.
const CHANGES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

type AgentGrant = AgentPermissions & { grantId: string; changeSource: ChangeSource };
type Row = Record<string, unknown>;

export type AgentDispatch = {
  authorizeAgent(token: string, clientLabel?: string | null): Promise<AgentGrant>;
  dispatch(name: string, args: unknown, changeSource: ChangeSource, options?: { check?: boolean }): Promise<unknown>;
  noteAgentChange(grantId: string): Promise<void>;
  businessNow(): Promise<{ now: string; today: string; timeZone: string; currency: string | null; country: string | null }>;
};

const refuse = (message: string, details: NotAllowedDetails) => new RpcError({ status: 403, code: "AGENT_NOT_ALLOWED", message, details });
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Every operation this grant allows, by name. */
const operationsOf = (grant: AgentGrant) =>
  [...RPC_NAMES].sort().flatMap((operation) => {
    const policy = operationPolicy(operation);
    return policy && !refusal(grant, policy) ? [{ operation, ...policy }] : [];
  });

/** The policy of `operation` for this grant; throws with the reason when the grant does not allow it. */
function allowed(grant: AgentGrant, operation: string, kind?: "read" | "change") {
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

/** The refusal of a money field this grant cannot see. */
const pricesOff = (message: string) => refuse(message, { why: "prices_off" });

/** An argument problem of `operation`, with what the operation takes, so that the agent need not look it up. */
function explained(error: RpcError, operation: string, grant: AgentGrant) {
  const { fields = [] } = (error.details ?? {}) as { fields?: [] };
  return new RpcError({
    status: 400,
    code: "VALIDATION_ERROR",
    message: error.message,
    details: { fields, arguments: describeArguments(agentSchema(operation), 0, grant.canSeePrices) },
  });
}

/** One dispatch in the grant's name. Its arguments are checked here first, so that a problem is worded for an agent. */
async function send(service: AgentDispatch, grant: AgentGrant, operation: string, args: Row, options?: { check?: boolean }) {
  const problems = argumentProblems(agentSchema(operation), args);
  if (problems.length) throw explained(badArguments(problems), operation, grant);
  try {
    return await service.dispatch(operation, args, grant.changeSource, options);
  } catch (error) {
    throw isRpcError(error) && error.is("VALIDATION_ERROR") ? explained(error, operation, grant) : error;
  }
}

/** Refuses arguments the operation does not have: its schema would drop them without a word. */
function refuseUnknown(operation: string, grant: AgentGrant, args: Row, stored?: Row | null) {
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

/** What an agent is shown of an answer: no money unless the grant sees prices, in the form agents read. */
const shownTo = (grant: AgentGrant, value: unknown) => readable(grant.canSeePrices ? value : withoutMoney(value));

/** The most rows the service gives a read that has a `limit` of its own; read_records does the paging. */
function mostRows(operation: string): number | undefined {
  const limit = shapeOf(agentSchema(operation))?.limit as { _def?: any } | undefined;
  const checks = limit?._def?.innerType?._def?.checks as Array<{ kind: string; value: number }> | undefined;
  return checks?.find((check) => check.kind === "max")?.value;
}

const missingRecord = (operation: string, id: unknown) =>
  new RpcError({ status: 404, code: "RECORD_NOT_FOUND", message: `${operation} found no record with the id ${JSON.stringify(id)}.`, details: { id: String(id) } });

async function readRecords(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const operation: string = input.operation;
  allowed(grant, operation, "read");
  const { limit: argumentLimit, ...args } = (input.arguments ?? {}) as Row;
  refuseUnknown(operation, grant, args);
  if (!grant.canSeePrices) {
    // A field to find, sort or show is judged by its name alone; the rows have lost their hidden numbers by then.
    const named = [...Object.keys(input.where ?? {}), ...(input.fields ?? []), ...(input.sort ? [input.sort.replace(/^-/, "")] : [])] as string[];
    const field = moneyFieldIn(args) ?? named.find((path) => path.split(".").some((name) => isHidden(name, null)));
    if (field) throw pricesOff(`This agent's grant does not allow seeing or setting prices, and ${field} is one. Leave it out.`);
  }
  const byId = "id" in (shapeOf(agentSchema(operation)) ?? {});
  if (byId && isEmpty(args.id)) throw badArguments([{ field: "arguments.id", problem: "is required, and is missing" }]);

  const most = mostRows(operation);
  const answer = await send(service, grant, operation, most ? { ...args, limit: most } : args);
  if (answer == null && byId) throw missingRecord(operation, args.id);
  const limit = input.limit ?? (Number.isInteger(argumentLimit) ? argumentLimit : undefined);
  const { result, notes, ...page } = pageOf(shownTo(grant, answer), { ...input, limit }, { max: most, one: byId });
  if (!grant.canSeePrices && hasHidden(answer)) notes.push("Money fields are left out: this grant does not see prices.");
  return { ...page, ...(notes.length ? { notes } : {}), result };
}

/** The record an edit replaces, as its module's read gives it (by its id, or among the rows of a list), or null when there is none. */
async function storedRecord(service: AgentDispatch, grant: AgentGrant, operation: string, id: unknown): Promise<Row | null> {
  const entry = rpcEntry(operation)?.entry;
  // An action's id names another record (the rental it closes) or a new row, never one it replaces.
  if (!entry?.getter || entry.action || typeof id !== "string") return null;
  const getter = `${operation.split(".")[0]}.${entry.getter}`;
  const byId = "id" in (shapeOf(agentSchema(getter)) ?? {});
  const read = await service.dispatch(getter, byId ? { id } : {}, grant.changeSource).catch((error) => {
    // A record the agent names itself and that is not there yet is being added; any other failure stops the edit.
    if (isRpcError(error) && error.status === 404) return null;
    throw error;
  });
  const record = (byId ? read : Object.values(listsIn(read)).flat().find((row) => isRow(row) && (row.publicId ?? row.id) === id)) as Row | null | undefined;
  // A copy, for its fields go back into a save; a field with nothing in it stays there, as null.
  return record ? (JSON.parse(JSON.stringify(record, (_name, value) => (value === undefined ? null : value))) as Row) : null;
}

/** A field of a stored record, in either of the forms a read gives it. */
const storedField = (stored: Row, name: string) => stored[name] ?? stored[toSnakeCase(name)];

/**
 * An agent that cannot see prices edits a record without them, and a save replaces the record: so
 * the stored record's hidden fields are put back into `args`. Where the hidden fields are inside
 * lines, or the record cannot be read back, the edit is refused: update_record can make it.
 */
function keepHiddenFields(operation: string, args: Row, stored: Row | null) {
  const entry = rpcEntry(operation)?.entry;
  if (entry?.action) return;
  const money = moneyArguments(agentSchema(operation));
  if (args.id == null || (!money.own.length && !money.inside.length)) return; // adding, or nothing hidden to lose
  if (money.inside.length || !entry?.getter) {
    throw pricesOff(`Sending the whole record back with ${operation} would lose its prices, which you cannot see.${entry?.getter ? " Use update_record: it keeps them." : ""}`);
  }
  for (const name of money.own) {
    const kept = stored && storedField(stored, name);
    if (kept != null) args[name] = kept;
  }
}

/**
 * Makes a record an agent read fit the operation that saves it, so it can be sent back as it is.
 * A read gives its `version` where a change takes `expectedVersion`, and gives an empty field as
 * null where most saves take an empty field only as left out: the version is carried over, and
 * the nulls the save's arguments refuse are left out.
 */
function asSaved(operation: string, args: Row) {
  if (args.id != null && args.expectedVersion == null && typeof args.version === "number") args.expectedVersion = args.version;
  const parsed = agentSchema(operation).safeParse(args);
  if (parsed.success) return;
  for (const { path } of parsed.error.issues) {
    let holder: unknown = args;
    for (const key of path.slice(0, -1)) holder = (holder as Record<string | number, unknown> | null)?.[key];
    const last = path.at(-1);
    if (holder && !Array.isArray(holder) && typeof last === "string" && (holder as Row)[last] === null) delete (holder as Row)[last];
  }
}

/** The moments the operation takes as numbers, from the ISO date-times an agent writes, in the business's time zone. */
async function readMoments(service: AgentDispatch, operation: string, args: Row) {
  for (const [name, field] of Object.entries(shapeOf(agentSchema(operation)) ?? {})) {
    if (typeof args[name] !== "string" || !isMoment(name, field)) continue;
    const { timeZone } = await service.businessNow();
    const at = zonedDateTimeToUtc(args[name] as string, timeZone);
    if (!at) throw badArguments([{ field: name, problem: "must be a date and time, such as 2026-12-24T09:30" }]);
    args[name] = at.getTime();
  }
}

/** What a line is for: a line that names another item, or is of another type, is priced anew. */
const LINE_IS = ["lineType", "catalogItemId", "itemId", "productServiceId", "inventoryItemId"] as const;

/**
 * The lists of `set` with what their lines leave out: a line sent with its id keeps its stored
 * fields, its price among them, unless it is now for something else. A line without an id is a new
 * one, and a stored line that is not sent is removed, which `notes` tells.
 */
function keepLines(operation: string, set: Row, stored: Row, notes: string[]): Row {
  const lists = Object.entries(lineArguments(agentSchema(operation))).filter(([name]) => Array.isArray(set[name]) && Array.isArray(stored[name]));
  const merged = lists.map(([name, fields]) => {
    const before = (stored[name] as unknown[]).filter(isRow);
    const sent = set[name] as unknown[];
    const left = before.filter((line) => !sent.some((one) => isRow(one) && one.id === line.id));
    const problems = sent.flatMap((one, index) => {
      if (!isRow(one)) return [];
      const field = `${name}[${index}].id`;
      if (one.id != null) return before.some((line) => line.id === one.id) ? [] : [{ field, problem: "is not a line of this record: leave the id out to add a line", allowed: before.map((line) => line.id) }];
      const twin = left.find((line) => LINE_IS.some((what) => what !== "lineType" && line[what] && line[what] === one[what]));
      return twin ? [{ field, problem: `is missing, and this item is already line ${String(twin.id)}: send that id to change the line and keep what you leave out` }] : [];
    });
    if (problems.length) throw badArguments(problems);
    if (left.length) notes.push(`${name}: ${left.length} of the ${before.length} lines there were not sent, so they are removed.`);
    const lines = sent.map((one) => {
      const line = isRow(one) ? before.find((other) => other.id === one.id) : undefined;
      if (!line || LINE_IS.some((what) => (one as Row)[what] !== undefined && (one as Row)[what] !== line[what])) return one;
      return { ...Object.fromEntries(fields.filter((field) => field in line).map((field) => [field, line[field]])), ...(one as Row) };
    });
    return [name, lines] as const;
  });
  return { ...set, ...Object.fromEntries(merged) };
}

/** A change's identity: with a retryKey the same call sent again is the same change, and without one a repeat is a new one. */
const identity = (grant: AgentGrant, retryKey?: string) =>
  retryKey ? createHash("sha256").update(`${grant.grantId} ${retryKey}`).digest("hex") : randomUUID();

/**
 * Tries an edit without saving it and refuses what the agent would not see coming: a field it left
 * out that the save would empty, and a null for a field that cannot be empty (the save keeps what
 * was there, or puts a usual value of its own in).
 */
async function refuseSurprises(service: AgentDispatch, grant: AgentGrant, operation: string, args: Row, asked: Row, stored: Row) {
  if (args.expectedVersion !== stored.version) return; // the save itself refuses it, and says which version is current
  const after = await send(service, grant, operation, args, { check: true });
  if (!isRow(after)) return;
  const problems = Object.keys(shapeOf(agentSchema(operation)) ?? {}).flatMap((field) => {
    if (!(field in after) || isEmpty(storedField(stored, field))) return [];
    if (!(field in args) && !(field in asked) && isEmpty(after[field])) {
      return [{ field, problem: "holds a value, and leaving it out would clear it. Send it as it is, send null to clear it, or change only some fields with update_record" }];
    }
    return asked[field] === null && !isEmpty(after[field]) ? [{ field, problem: "cannot be empty: give it the value it should have, or leave it out of the change" }] : [];
  });
  if (problems.length) throw badArguments(problems);
}

/** What kleaf saved in another form than it was sent: a phone with its country code, a country's code. */
function savedOtherwise(operation: string, asked: Row, after: Row): string[] {
  const shape = shapeOf(agentSchema(operation)) ?? {};
  return Object.entries(asked).flatMap(([name, sent]) => {
    const kept = after[name];
    if (!(name in shape) || isMoment(name, shape[name]!) || name === "id" || isEmpty(sent) || isEmpty(kept)) return [];
    // Spaces and dashes alone are no other value: "+30 210 000 1111".
    const bare = (value: unknown) => String(value).replace(/[\s().-]/g, "");
    if (typeof sent === "object" || typeof kept === "object" || bare(sent) === bare(kept)) return [];
    return [`${name} is ${JSON.stringify(kept)} (you sent ${JSON.stringify(sent)})`];
  });
}

/** The record an action was about, as it is after it: what the next change of it needs. */
async function recordNow(service: AgentDispatch, grant: AgentGrant, operation: string, id: unknown) {
  const module = operation.split(".")[0]!;
  const getter = RPC_NAMES.filter((name) => name.startsWith(`${module}.`)).map((name) => rpcEntry(name)!.entry.getter).find(Boolean);
  if (typeof id !== "string" || !getter || !("id" in (shapeOf(agentSchema(`${module}.${getter}`)) ?? {}))) return null;
  const record = await service.dispatch(`${module}.${getter}`, { id }, grant.changeSource).catch(() => null);
  if (!isRow(record) || typeof record.version !== "number") return null;
  const status = record.status ?? record.agreementStatus ?? record.listingStatus;
  return { id, version: record.version, ...(status == null ? {} : { status }) };
}

/** Sends a change (or tries it, with `check`) and says what it did, and what is worth knowing about it. */
async function save(
  service: AgentDispatch,
  grant: AgentGrant,
  operation: string,
  args: Row,
  { asked, stored, notes, check = false }: { asked: Row; stored: Row | null; notes: string[]; check?: boolean },
) {
  const result = await send(service, grant, operation, args, { check });
  if (!check) await service.noteAgentChange(grant.grantId);
  const after = shownTo(grant, result);
  // The version sent was already behind, and it was no conflict: this very change was saved by an earlier call.
  const repeated = !check && stored !== null && typeof args.expectedVersion === "number" && args.expectedVersion < Number(stored.version);
  const changed = stored && !repeated && isRow(after) ? changesBetween(shownTo(grant, stored) as Row, after) : undefined;
  const otherwise = isRow(after) ? savedOtherwise(operation, asked, after) : [];
  const record = check || (isRow(result) && "version" in result) ? null : await recordNow(service, grant, operation, args.id);

  if (check) notes.unshift("This was only a check: nothing was saved, and a new id or number shown here is not kept. Send it again without check to save it.");
  if (repeated) notes.push("An earlier call with this retryKey already saved this change, and it was not saved twice. Other changes may have come after it: read the record for how it is now.");
  if (otherwise.length) notes.push(`Kept in kleaf's own form: ${otherwise.join(", ")}.`);
  else if (changed && !Object.keys(changed).length) notes.push("Nothing you sent differs from what the record already holds.");
  if (!repeated) {
    const read = (name: string, input: Row = {}) => service.dispatch(name, input, grant.changeSource) as Promise<never>;
    notes.push(...(await changeNotes(operation, { saved: result, asked, stored, read, now: (await service.businessNow()).now, seesPrices: grant.canSeePrices, check })));
  }
  if (!grant.canSeePrices && hasHidden(result)) notes.push("Money fields are left out: this grant does not see prices.");
  return { saved: !check, ...(record ? { record } : {}), ...(changed ? { changed } : {}), ...(notes.length ? { notes } : {}), result: after };
}

async function changeRecords(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const operation: string = input.operation;
  allowed(grant, operation, "change");
  // A copy in the form the bridge sends: it is changed below, and JSON holds no undefined.
  const args = JSON.parse(JSON.stringify(input.arguments ?? {})) as Row;
  const stored = await storedRecord(service, grant, operation, args.id);
  if (typeof args.id === "string") delete args.publicId;
  const { version, ...fields } = args;
  refuseUnknown(operation, grant, fields, stored);
  const { windowOnly = [], agentSends = {} } = rpcEntry(operation)?.entry ?? {};
  for (const name of windowOnly) delete args[name];
  Object.assign(args, agentSends);
  if (version !== undefined) args.version = version;
  if (!grant.canSeePrices) {
    const field = moneyFieldIn(args);
    if (field) throw pricesOff(`This agent's grant does not allow seeing or setting prices, and ${field} is one. Leave it out.`);
  }

  const notes: string[] = [];
  const shape = shapeOf(agentSchema(operation)) ?? {};
  if (stored) {
    const before = shownTo(grant, stored) as Row;
    const ignored = Object.keys(fields).filter((name) => !(name in shape) && JSON.stringify(fields[name]) !== JSON.stringify(before[name]));
    if (ignored.length) notes.push(`Not saved: ${ignored.join(", ")}. kleaf works these out itself, or they have an operation of their own.`);
  }
  const zoned = zonedTimes(agentSchema(operation), args);
  if (zoned.length) throw badArguments(zoned);
  const asked = { ...args };
  if (!grant.canSeePrices) keepHiddenFields(operation, args, stored);
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = identity(grant, input.retryKey);

  if (stored) await refuseSurprises(service, grant, operation, args, asked, stored);
  return save(service, grant, operation, args, { asked, stored, notes, check: input.check });
}

const updates = (grant: AgentGrant) =>
  operationsOf(grant).flatMap(({ operation, kind }): string[] => {
    const entry = rpcEntry(operation)!.entry;
    return kind === "change" && entry.getter && !entry.action ? [operation] : [];
  });

async function updateRecord(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const { operation, id, version, set } = input as { operation: string; id: string; version: number; set: Row };
  allowed(grant, operation, "change");
  if (!updates(grant).includes(operation)) {
    throw badArguments([{ field: "operation", problem: `cannot be ${operation}, which does not save a whole record: run it with change_records`, allowed: updates(grant) }]);
  }
  const stored = await storedRecord(service, grant, operation, id);
  if (!stored) throw missingRecord(operation, id);

  const schema = agentSchema(operation);
  const shape = shapeOf(schema) ?? {};
  const beside = ["id", "version", "expectedVersion"].filter((name) => name in set);
  if (beside.length) throw badArguments(beside.map((name) => ({ field: `set.${name}`, problem: "goes beside set, not in it" })));
  if (!Object.keys(set).length) throw explained(badArguments([{ field: "set", problem: "names no field to change" }]), operation, grant);
  // At the top every field named must be one the save takes; inside a list sent back whole, what a read adds may stay.
  const readOnly = Object.keys(set).filter((name) => !(name in shape) && name in stored);
  if (readOnly.length) {
    throw explained(badArguments(readOnly.map((field) => ({ field, problem: "cannot be set here: kleaf works it out, or it has an operation of its own" }))), operation, grant);
  }
  refuseUnknown(operation, grant, set, stored);
  if (!grant.canSeePrices) {
    // Lines with an id keep the prices that are not sent (keepLines); any other list would lose them.
    const field = moneyFieldIn(set) ?? moneyArguments(schema).inside.find((name) => name in set && !(name in lineArguments(schema)));
    if (field) throw pricesOff(`This agent's grant does not allow seeing or setting prices, and ${field} holds them. Leave it out.`);
  }
  const zoned = zonedTimes(schema, set);
  if (zoned.length) throw badArguments(zoned);

  const kept = Object.keys(shape).flatMap((name) => {
    const value = storedField(stored, name);
    return value === undefined ? [] : [[name, value] as const];
  });
  const notes: string[] = [];
  const args: Row = { ...Object.fromEntries(kept), ...(JSON.parse(JSON.stringify(keepLines(operation, set, stored, notes))) as Row), id, expectedVersion: version };
  // A paid amount says by itself whether that is all of it: the old status would overrule it.
  if ("paidAmount" in set && !("paymentStatus" in set)) delete args.paymentStatus;
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = identity(grant, input.retryKey);
  await refuseSurprises(service, grant, operation, args, set, stored);
  return save(service, grant, operation, args, { asked: set, stored, notes, check: input.check });
}

/** The records of any kind that hold what the agent looks for, the closest first. */
async function findRecords(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const query: string = input.query.trim();
  if (!query) throw badArguments([{ field: "query", problem: "is empty: give a name, a phone, an email or a number" }]);
  const asked = SEARCHABLE.filter(({ kind }) => !input.kinds || input.kinds.includes(kind));
  const open = asked.filter(({ list }) => !refusal(grant, operationPolicy(list)!));
  if (!open.length) allowed(grant, asked[0]!.list, "read");
  const key = searchKey(query);
  const found = await Promise.all(
    open.map(async ({ kind, list, open: getter, words, label, detail }) => {
      const answer = await service.dispatch(list, {}, grant.changeSource);
      return (answer as Row[]).map((raw) => (grant.canSeePrices ? raw : (withoutMoney(raw) as Row))).flatMap((raw) => {
        const row = { ...raw, id: raw.publicId ?? raw.id } as Row & { id: string };
        const texts = [row.id, ...words(row)];
        if (!matchesQuery(texts, query)) return [];
        const name = label(row) || row.id;
        const rank = texts.some((text) => searchKey(text ?? "") === key) ? 0 : searchKey(name).startsWith(key) ? 1 : 2;
        return [{ rank, item: { kind, id: row.id, label: name, detail: detail(row).filter(Boolean).join(", "), version: row.version, open: getter } }];
      });
    }),
  );
  const rows = found.flat().sort((l, r) => l.rank - r.rank).map(({ item }) => item);
  const { result, notes, ...page } = pageOf(rows, { limit: input.limit ?? DEFAULT_ROWS, offset: input.offset });
  const off = asked.filter((one) => !open.includes(one)).map(({ kind, list }) => `${kind} (${operationPolicy(list)!.area})`);
  const told = rows.length ? notes : [`Nothing matches ${JSON.stringify(query)}. Try fewer words, part of the name, or another spelling.`];
  if (off.length) told.push(`Not searched, because their area is off for you: ${off.join(", ")}.`);
  return { ...page, ...(told.length ? { notes: told } : {}), items: result };
}

/** Where the agent stands: the business's day and money, what its grant allows, and what waits for attention. */
async function businessOverview(service: AgentDispatch, grant: AgentGrant) {
  const may = (operation: RpcName) => !refusal(grant, operationPolicy(operation)!);
  const [business, profile, attention] = await Promise.all([
    service.businessNow(),
    may("businessProfile.getBusinessProfile") ? service.dispatch("businessProfile.getBusinessProfile", {}, grant.changeSource) : null,
    may("reminders.listReminders") ? (service.dispatch("reminders.listReminders", {}, grant.changeSource) as Promise<RpcResult<"reminders.listReminders">>) : null,
  ]);
  const waiting: Record<string, number> = {};
  for (const { category } of attention?.reminders ?? []) waiting[category] = (waiting[category] ?? 0) + 1;
  return {
    business: { name: (profile as { companyName?: string } | null)?.companyName || undefined, ...business },
    youMay: {
      read: grant.canRead,
      change: grant.canChange,
      seePrices: grant.canSeePrices,
      areas: AGENT_AREAS.filter((area) => grant.areas.includes(area)),
      areasOff: AGENT_AREAS.filter((area) => !grant.areas.includes(area)),
    },
    ...(attention ? { needsAttention: { ...waiting, readWith: "reminders.listReminders" } } : {}),
    guide: (grant.canChange ? AGENT_GUIDE : AGENT_READING_GUIDE).slice(1),
  };
}

/** The operations about the words of `search`: those with all of them, or else (not `whole`) those with the most. */
function closest<One extends { operation: RpcName }>(operations: One[], search: string): { found: One[]; whole: boolean } {
  const texts = ({ operation }: One) => {
    const { summary, note, also } = OPERATION_WORDS[operation]!;
    return [operation, operation.replace(/([a-z])([A-Z])/g, "$1 $2"), summary, note, also];
  };
  const all = operations.filter((one) => matchesQuery(texts(one), search));
  if (all.length) return { found: all, whole: true };
  // Only words an operation has at their start count here: "order" is not in "reorder".
  const words = search.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2).map(searchKey);
  const ranked = operations.map((one) => {
    const its = texts(one).flatMap((text) => (text ?? "").split(/[^\p{L}\p{N}]+/u)).map(searchKey);
    return { one, hits: words.filter((word) => its.some((other) => other.startsWith(word))).length };
  });
  const most = Math.max(0, ...ranked.map(({ hits }) => hits));
  return { found: most ? ranked.filter(({ hits }) => hits === most).map(({ one }) => one) : [], whole: false };
}

/** The operations this grant allows: all of them by name, or some with their arguments. */
async function listOperations(grant: AgentGrant, input: Record<string, any>) {
  const { area, search, operations } = input as { area?: string; search?: string; operations?: RpcName[] };
  // One name that is refused does not cost the answer about the others.
  const refused = (operations ?? []).flatMap((operation) => {
    try {
      allowed(grant, operation);
      return [];
    } catch (error) {
      if (operations!.length === 1 || !isRpcError(error)) throw error;
      const { didYouMean } = (error.details ?? {}) as { didYouMean?: string[] };
      return [`${error.message}${didYouMean?.length ? ` Did you mean ${didYouMean.join(" or ")}?` : ""}`];
    }
  });
  const fitting = operationsOf(grant).filter((one) => (!area || one.area === area) && (!operations || operations.includes(one.operation)));
  const { found, whole } = search ? closest(fitting, search) : { found: fitting, whole: true };
  const detailed = whole && Boolean(area || search || operations);
  const rows = found
    .map(({ operation, area: its, kind }) => {
      const { summary, note, example } = OPERATION_WORDS[operation]!;
      if (!detailed) return { operation, area: its, kind, summary };
      return {
        operation,
        area: its,
        kind,
        summary,
        ...(note ? { note } : {}),
        arguments: describeArguments(agentSchema(operation), 0, grant.canSeePrices),
        ...(example ? { example: grant.canSeePrices ? example : withoutMoney(example) } : {}),
      };
    });
  const off = AGENT_AREAS.filter((one) => !grant.areas.includes(one));
  const notes = [
    ...(detailed || !whole ? [] : ["Give area, search or operations to get each one's arguments, notes and an example."]),
    ...refused,
    ...(rows.length ? [] : ["No operation this grant allows fits that. Without search, list_operations names them all."]),
    ...(rows.length && !whole ? ["No operation has all of these words. These have the most of them: send the ones you want in operations for their arguments."] : []),
    ...(off.length ? [`Areas off for you: ${off.join(", ")}.`] : []),
  ];
  return { seesPrices: grant.canSeePrices, ...(notes.length ? { notes } : {}), operations: rows };
}

/**
 * A tool that lists the window's list RPC's rows for a search, through an allow-list projection
 * (`read`), so no price leaves it: at most `limit` of them (default DEFAULT_ROWS).
 */
function listTool(def: {
  name: string;
  title: string;
  description: string;
  query: string;
  rpc: RpcName;
  read: (dispatch: (name: RpcName) => Promise<any>, query: string) => Promise<Row[]>;
}): AgentToolDef {
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    input_schema: {
      type: "object",
      properties: { query: { type: "string", maxLength: QUERY_MAX, description: def.query }, limit: limitArgument(DEFAULT_ROWS), offset: OFFSET },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    rpc: def.rpc,
    run: async (service, grant, { query = "", limit = DEFAULT_ROWS, offset }) => {
      allowed(grant, def.rpc, "read");
      const { result, notes, ...page } = pageOf(await def.read((name) => service.dispatch(name, {}, grant.changeSource), query), { limit, offset });
      const told = page.total === 0 && query ? [`Nothing matches ${JSON.stringify(query)}. Try fewer words, or part of the name.`] : notes;
      return { ...page, ...(told.length ? { notes: told } : {}), items: result };
    },
  };
}

const limitArgument = (usual: number) => ({ type: "integer" as const, minimum: 1, description: `Most rows to return (${usual} unless you say, at most ${AGENT_ROW_CAP}).` });
const OFFSET = { type: "integer" as const, minimum: 0, description: "Rows to skip: the nextOffset of the answer before, for the next page." };
const OPERATION = { type: "string" as const, maxLength: 100, description: "An operation's name from list_operations, such as customers.listCustomers." };
const CHECK = { type: "boolean" as const, description: "true: do everything but save, and show what would change." };
const RETRY_KEY = {
  type: "string" as const,
  maxLength: 100,
  description: "Any text of your own for this one change. If you lose the answer, send the same call with the same retryKey: it is never saved twice.",
};

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    name: "business_overview",
    title: "Business overview",
    description:
      "Start here. Gives the business's date, time zone and currency, what this grant lets you do, how many things need attention, and how to work with kleaf.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
    run: (service, grant) => businessOverview(service, grant),
  },
  {
    name: "find_records",
    title: "Find records",
    description:
      "Find a record of any kind by a name, phone, email, number, plate or id: customers, suppliers, inventory and catalog items, vehicles, invoices, quotes, " +
      "orders, appointments, leads, staff and stays. Returns each match's kind, id, name and a few details, and the operation that opens it. " +
      "Use it to get an id before you read or change a record.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: QUERY_MAX, description: "What to look for. Letter case, accents and the order of words do not matter." },
        kinds: { type: "array", items: { type: "string", enum: SEARCHABLE.map(({ kind }) => kind) }, description: "Only these kinds of record." },
        limit: limitArgument(DEFAULT_ROWS),
        offset: OFFSET,
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: findRecords,
  },
  listTool({
    name: "search_catalog",
    title: "Search the catalog",
    description:
      "Search the business's catalog of products, services and bundles by name or classification. " +
      "Returns each item's id, name, type, unit, classification and whether it is active. Prices are not included.",
    query: "Words to look for. Leave empty to list items.",
    rpc: "catalog.listCatalogItems",
    // The catalog list comes active first, then by name.
    read: async (dispatch, query) => {
      const items: RpcResult<"catalog.listCatalogItems"> = await dispatch("catalog.listCatalogItems");
      return items
        .filter((item) => matchesQuery(SEARCH_FIELDS.catalogItem(item), query))
        .map((item) => ({
          id: item.id,
          name: item.customName,
          itemType: item.itemType,
          unit: item.unitLabel,
          category: item.categoryCode || item.categoryLabel ? { code: item.categoryCode || null, label: item.categoryLabel || null } : null,
          isActive: item.isActive,
        }));
    },
  }),
  listTool({
    name: "stock_summary",
    title: "Stock levels",
    description:
      "List stock levels: each inventory item's id, SKU, name and unit, its location and the quantity on hand, " +
      "by name and then location. Cost and selling prices are not included.",
    query: "Words in the item's name, SKU, barcode, description or id. Leave empty to list items.",
    rpc: "inventory.listInventoryItems",
    read: async (dispatch, query) => {
      const [items, places]: [RpcResult<"inventory.listInventoryItems">, RpcResult<"locations.listLocations">] = await Promise.all([
        dispatch("inventory.listInventoryItems"),
        dispatch("locations.listLocations"),
      ]);
      const placeName = new Map(places.map((place) => [place.id, place.name]));
      return items
        .filter((item) => matchesQuery(SEARCH_FIELDS.inventoryItem(item), query))
        .map((item) => ({
          id: item.id,
          sku: item.sku,
          name: item.name,
          unit: item.unit,
          location: item.locationId ? { id: item.locationId, name: placeName.get(item.locationId) ?? null } : null,
          quantityOnHand: item.currentStock,
        }))
        .sort((l, r) => l.name.localeCompare(r.name) || (l.location?.name ?? "").localeCompare(r.location?.name ?? ""));
    },
  }),
  {
    name: "list_operations",
    title: "List operations",
    description:
      "List the operations this grant allows, each with its area, whether it reads or changes records, and what it does. " +
      "With area, search or operations it also gives their arguments (a name ending in ? may be left out), notes and an example: " +
      "look an operation up this way before you first use it in read_records, change_records or update_record.",
    input_schema: {
      type: "object",
      properties: {
        area: { type: "string", enum: AGENT_AREAS, description: "Only this area's operations." },
        search: { type: "string", maxLength: QUERY_MAX, description: "Only operations about these words, such as: receive order." },
        operations: { type: "array", items: { type: "string", maxLength: 100 }, description: "Only these operations, by name." },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: (_service, grant, input) => listOperations(grant, input),
  },
  {
    name: "read_records",
    title: "Read records",
    description:
      `Run one reading operation from list_operations. A list comes ${AGENT_ROW_CAP} rows at a time at most, with empty and very long fields left out; total says how many matched, and nextOffset ` +
      "how to get the next ones. Narrow a list with query, where, sort and fields instead of reading all of it. A single record comes whole. " +
      "Money fields are left out unless the grant allows seeing prices.",
    input_schema: {
      type: "object",
      properties: {
        operation: OPERATION,
        arguments: { type: "object", description: "The operation's own arguments, as list_operations describes them." },
        query: { type: "string", maxLength: QUERY_MAX, description: "Only rows with these words in any of their texts." },
        where: {
          type: "object",
          description:
            'Only rows whose fields match, all of them: {"status": "draft"}, one of several {"status": ["sent", "accepted"]}, ' +
            'a range {"date": {"min": "2026-12-01", "max": "2026-12-31"}}, or an empty field {"phone": null}. A dot reaches inside: "items.catalogItemId".',
        },
        sort: { type: "string", maxLength: 100, description: 'A field to sort by; with - in front, largest or latest first: "-date".' },
        fields: { type: "array", items: { type: "string", maxLength: 100 }, description: 'Only these fields of each row (the id always comes). A dot reaches inside: "items.name".' },
        limit: limitArgument(AGENT_ROW_CAP),
        offset: OFFSET,
      },
      required: ["operation"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: readRecords,
  },
  {
    name: "change_records",
    title: "Add records and run actions",
    description:
      "Run one changing operation from list_operations: add a record, or do something with one, such as receive an order or complete a repair. " +
      "It applies at once, shows in kleaf's History under this agent's name, and the person can reverse it there. Nothing can be deleted. " +
      "An operation on an existing record takes its id and the version you read; a version that is no longer current is refused. " +
      "To change some fields of a record, use update_record: here the whole record would have to be sent back.",
    input_schema: {
      type: "object",
      properties: {
        operation: { ...OPERATION, description: "An operation's name from list_operations, such as customers.upsertCustomer." },
        arguments: { type: "object", description: "The operation's own arguments, as list_operations describes them." },
        check: CHECK,
        retryKey: RETRY_KEY,
      },
      required: ["operation", "arguments"],
      additionalProperties: false,
    },
    annotations: CHANGES,
    run: changeRecords,
  },
  {
    name: "update_record",
    title: "Change a record",
    description:
      "Change some fields of one record and keep the rest as it is. Name the operation that saves it (an upsert… from list_operations), the record's id, " +
      "the version you read, and in set only the fields to change. A list in set replaces the old one: send each line that stays with its id, and it keeps the fields you leave out; " +
      "a line without an id is added, and a line you do not send is removed. The answer shows each field before and after. " +
      "It applies at once, and the person can reverse it in kleaf's History.",
    input_schema: {
      type: "object",
      properties: {
        operation: { ...OPERATION, description: "The operation that saves this kind of record, such as customers.upsertCustomer." },
        id: { type: "string", maxLength: 100, description: "The record's id." },
        version: { type: "integer", minimum: 1, description: "The version the record had when you read it." },
        set: { type: "object", description: 'The fields to change and their new values: {"phone": "+302101234567"}. null empties a field.' },
        check: CHECK,
        retryKey: RETRY_KEY,
      },
      required: ["operation", "id", "version", "set"],
      additionalProperties: false,
    },
    annotations: CHANGES,
    run: updateRecord,
  },
];

/**
 * Runs one tool call for an agent: the grant's token and switches are checked
 * on every call, so a revoked, paused or narrowed grant, or another business
 * file, refuses the next one.
 */
export async function runAgentTool(
  service: AgentDispatch,
  call: { token: string; tool: string; input: Record<string, unknown>; clientLabel?: string | null },
): Promise<Record<string, unknown>> {
  const tool = AGENT_TOOLS.find((def) => def.name === call.tool);
  if (!tool) throw new RpcError({ status: 404, code: "TOOL_NOT_FOUND", message: `Unknown tool: ${call.tool}` });
  const grant = await service.authorizeAgent(call.token, call.clientLabel);
  return tool.run(service, grant, readInput(tool.input_schema, call.input ?? {}));
}
