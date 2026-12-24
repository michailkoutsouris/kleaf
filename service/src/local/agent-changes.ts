// The changes an agent makes: change_records (add a record, run an action) and update_record (some
// fields of one record). A save here replaces the whole record, so what the agent did not send is
// kept or the edit is refused, a call sent again is saved once, and the answer says what it did.
import { toSnakeCase } from "drizzle-orm/casing";
import { createHash, randomUUID } from "node:crypto";

import { isRpcError, RpcError } from "../lib/rpc-error";
import { zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import { rpcEntry, RPC_NAMES } from "../../../src/shared/rpc-catalogue";
import { agentSchema, badArguments, isMoment, lineArguments, moneyArguments, shapeOf, zonedTimes } from "./agent-arguments";
import { allowed, explained, isRow, missingRecord, operationsOf, pricesOff, refuseUnknown, send, shownAnswer, shownTo, type AgentDispatch, type AgentGrant, type Row } from "./agent-calls";
import { changeNotes } from "./agent-notes";
import { moneyFieldIn } from "./agent-policy";
import { changesBetween, isEmpty, listsIn } from "./agent-records";
import { canonicalRequestJson } from "./mutations";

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
 * null (or as no text) where most saves take it only as left out: the version is carried over,
 * and the empty values the save's arguments refuse are left out.
 */
function asSaved(operation: string, args: Row) {
  if (args.id != null && args.expectedVersion == null && typeof args.version === "number") args.expectedVersion = args.version;
  const parsed = agentSchema(operation).safeParse(args);
  if (parsed.success) return;
  for (const { path } of parsed.error.issues) {
    let holder: unknown = args;
    for (const key of path.slice(0, -1)) holder = (holder as Record<string | number, unknown> | null)?.[key];
    const last = path.at(-1);
    if (holder && !Array.isArray(holder) && typeof last === "string" && ((holder as Row)[last] === null || (holder as Row)[last] === "")) delete (holder as Row)[last];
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

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * A change's identity. With a retryKey it is the key and then what the call asks for, so the same
 * call sent again is known for the same change; without one a repeat is a new change.
 */
function identity(grant: AgentGrant, { retryKey, check, ...asked }: Record<string, any>) {
  if (!retryKey || check) return randomUUID();
  return `${sha256(`${grant.grantId} ${retryKey}`)}:${sha256(canonicalRequestJson(JSON.parse(JSON.stringify(asked))))}`;
}

/**
 * The answer of a change this retryKey already saved, or null when it saved none. It is looked up
 * before anything is read: by the second call the record may be another one, and merging the call
 * into it would make a different change of it.
 */
async function savedBefore(service: AgentDispatch, grant: AgentGrant, operation: string, clientMutationId: string, subject: unknown) {
  const [key, asked] = clientMutationId.split(":");
  const before = asked ? await service.changeSavedAs(operation, `${key}:`) : null;
  if (!before) return null;
  if (before.clientMutationId !== clientMutationId) {
    throw new RpcError({ status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This retryKey already saved another change." });
  }
  const { result, notes } = shownAnswer(grant, before.result);
  const record = await recordNow(service, grant, operation, subject, before.result);
  return {
    saved: true,
    ...(record ? { record } : {}),
    notes: ["An earlier call with this retryKey already went through: this is its answer, and nothing was done twice. Other changes may have come after it, so read the record for how it is now.", ...notes],
    result,
  };
}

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

/**
 * What kleaf saved in another form than it was sent: a phone with its country code, a country's
 * code. A number that came out another one is told by itself, for it is no matter of form.
 */
function savedOtherwise(operation: string, asked: Row, after: Row): string[] {
  const shape = shapeOf(agentSchema(operation)) ?? {};
  const others = Object.entries(asked).filter(([name, sent]) => {
    const kept = after[name];
    if (!(name in shape) || isMoment(name, shape[name]!) || name === "id" || isEmpty(sent) || isEmpty(kept)) return false;
    // Spaces and dashes alone are no other value: "+30 210 000 1111".
    const bare = (value: unknown) => String(value).replace(/[\s().-]/g, "");
    return typeof sent !== "object" && typeof kept !== "object" && (typeof sent === "number" ? sent !== kept : bare(sent) !== bare(kept));
  });
  const told = (numbers: boolean) =>
    others.filter(([, sent]) => (typeof sent === "number") === numbers).map(([name, sent]) => `${name} is ${JSON.stringify(after[name])} (you sent ${JSON.stringify(sent)})`).join(", ");
  return [told(true) && `Saved otherwise than sent: ${told(true)}.`, told(false) && `Kept in kleaf's own form: ${told(false)}.`].filter(Boolean);
}

/** The record a call is about: the lead a note is added to, the item a movement moves, or the one its id names. */
const subjectOf = (args: Row) => args.leadId ?? args.itemId ?? args.id;

/** The record an action was about, as it is after it, for the next change of it; null when the answer is that record itself. */
async function recordNow(service: AgentDispatch, grant: AgentGrant, operation: string, id: unknown, answer: unknown) {
  if (typeof id !== "string" || (isRow(answer) && answer.id === id && "version" in answer)) return null;
  const module = operation.split(".")[0]!;
  const getter = RPC_NAMES.filter((name) => name.startsWith(`${module}.`)).map((name) => rpcEntry(name)!.entry.getter).find((name) => name?.startsWith("get"));
  if (!getter) return null;
  const record = await service.dispatch(`${module}.${getter}`, { id }, grant.changeSource).catch(() => null);
  if (!isRow(record) || typeof record.version !== "number") return null;
  const status = record.status ?? record.agreementStatus ?? record.listingStatus ?? record.stage;
  return { id, version: record.version, ...(status == null || !grant.canRead ? {} : { status }) };
}

/**
 * Whether the call found its work done already and wrote nothing: a change always counts the
 * record's version up, and a rental or listing that has its document answers that one.
 */
const wasDone = (operation: string, args: Row, result: unknown, started: number) =>
  isRow(result) &&
  (rpcEntry(operation)!.entry.agentSends
    ? typeof result.createdAt === "number" && result.createdAt < started
    : result.id === args.id && typeof result.version === "number" && result.version === args.expectedVersion);

/** Sends a change (or tries it, with `check`) and says what it did, and what is worth knowing about it. */
async function save(
  service: AgentDispatch,
  grant: AgentGrant,
  operation: string,
  args: Row,
  { asked, stored, notes, check = false }: { asked: Row; stored: Row | null; notes: string[]; check?: boolean },
) {
  const started = Date.now();
  const result = await send(service, grant, operation, args, { check });
  // An edit that changes nothing may write nothing either. Whether it did is not told where reading is off: it would answer a guess.
  const idle = wasDone(operation, args, result, started) && (grant.canRead || !stored);
  if (!check && !idle) await service.noteAgentChange(grant.grantId);
  const { result: after, notes: leftOut } = shownAnswer(grant, result);
  const compared = grant.canRead && isRow(after) && (!idle || stored);
  const changed = compared && stored ? changesBetween(shownTo(grant, stored) as Row, after) : undefined;
  const otherwise = compared ? savedOtherwise(operation, asked, after) : [];
  const record = check ? null : await recordNow(service, grant, operation, subjectOf(args), result);

  if (check) notes.unshift("This was only a check: nothing was saved, and a new id or number shown here is not kept. Send it again without check to save it.");
  if (idle && !stored) notes.push("This was done already: the result is what was there, and nothing you sent was used or saved.");
  notes.push(...otherwise);
  if (changed && !otherwise.length && !Object.keys(changed).length) notes.push("Nothing you sent differs from what the record already holds.");
  if (!idle) {
    const { now } = await service.businessNow();
    const read = (name: string, input: Row = {}) => service.dispatch(name, input, grant.changeSource) as Promise<never>;
    notes.push(...(await changeNotes(operation, { saved: result, asked, stored, read, now, seesPrices: grant.canSeePrices, reads: grant.canRead, check })));
  }
  notes.push(...leftOut);
  return { saved: !check && !idle, ...(record ? { record } : {}), ...(changed ? { changed } : {}), ...(notes.length ? { notes } : {}), result: after };
}

export async function changeRecords(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const operation: string = input.operation;
  allowed(grant, operation, "change");
  const clientMutationId = identity(grant, input);
  const before = await savedBefore(service, grant, operation, clientMutationId, subjectOf(input.arguments));
  if (before) return before;
  // A copy in the form the bridge sends: it is changed below, and JSON holds no undefined.
  const args = JSON.parse(JSON.stringify(input.arguments)) as Row;
  const stored = await storedRecord(service, grant, operation, args.id);
  if (typeof args.id === "string") delete args.publicId;
  const { version, ...fields } = args;
  const { windowOnly = [], agentSends = {}, getter, action } = rpcEntry(operation)!.entry;
  // A record sent back with its version that is no longer there: that is what is wrong, and the save says it.
  const gone = !stored && getter && !action && args.id != null && (version ?? args.expectedVersion) != null;
  if (!gone) refuseUnknown(operation, grant, fields, stored);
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
    const shown = shownTo(grant, stored) as Row;
    const ignored = Object.keys(fields).filter((name) => !(name in shape) && JSON.stringify(fields[name]) !== JSON.stringify(shown[name]));
    if (ignored.length) notes.push(`Not saved: ${ignored.join(", ")}. kleaf works these out itself, or they have an operation of their own.`);
  }
  const zoned = zonedTimes(agentSchema(operation), args);
  if (zoned.length) throw badArguments(zoned);
  const asked = { ...args };
  if (!grant.canSeePrices) keepHiddenFields(operation, args, stored);
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = clientMutationId;

  if (stored) await refuseSurprises(service, grant, operation, args, asked, stored);
  return save(service, grant, operation, args, { asked, stored, notes, check: input.check });
}

const updates = (grant: AgentGrant) =>
  operationsOf(grant).flatMap(({ operation, kind }): string[] => {
    const entry = rpcEntry(operation)!.entry;
    return kind === "change" && entry.getter && !entry.action ? [operation] : [];
  });

export async function updateRecord(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const { operation, id, version, set } = input as { operation: string; id: string; version: number; set: Row };
  allowed(grant, operation, "change");
  if (!updates(grant).includes(operation)) {
    throw badArguments([{ field: "operation", problem: `cannot be ${operation}, which does not save a whole record: run it with change_records`, allowed: updates(grant) }]);
  }
  const clientMutationId = identity(grant, input);
  const before = await savedBefore(service, grant, operation, clientMutationId, id);
  if (before) return before;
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
  // A copy: what is fitted to the save below must not change the stored record it is compared with.
  const args: Row = { ...(JSON.parse(JSON.stringify({ ...Object.fromEntries(kept), ...keepLines(operation, set, stored, notes) })) as Row), id, expectedVersion: version };
  // A paid amount says by itself whether that is all of it: the old status would overrule it.
  if ("paidAmount" in set && !("paymentStatus" in set)) delete args.paymentStatus;
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = clientMutationId;
  await refuseSurprises(service, grant, operation, args, set, stored);
  return save(service, grant, operation, args, { asked: set, stored, notes, check: input.check });
}
