// The changes an agent makes: change_records (add a record, run an action) and update_record (some
// fields of one record). A save here replaces the whole record, so what the agent did not send is
// kept or the edit is refused, a call sent again is saved once, and the answer says what it did.
import { toSnakeCase } from "drizzle-orm/casing";
import { createHash, randomUUID } from "node:crypto";

import { isRpcError, RpcError } from "../lib/rpc-error";
import type { LoggedChange } from "../routes/types";
import { zonedDateTimeToUtc } from "../../../src/shared/business-dates";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { rpcEntry, RPC_NAMES } from "../../../src/shared/rpc-catalogue";
import { agentSchema, badArguments, isMoment, keyedArguments, lineArguments, moneyArguments, offTheClock, shapeOf } from "./agent-arguments";
import { allowed, explained, isRow, missingRecord, operationsOf, pricesOff, refuseUnknown, send, shownAnswer, shownTo, type AgentDispatch, type AgentGrant, type Row } from "./agent-calls";
import { changeNotes, WHY_IDLE } from "./agent-notes";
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
/** What a sent line and its saved one have alike when no id tells: what it is for, and what it is called. */
const LINE_MARKS = [...LINE_IS, "name", "description", "minQuantity"];
/** What a line that is now for another item keeps: how many, and what was written beside it. */
const KEPT_ANYWAY = ["quantity", "quantityOrdered", "notes"];

/** The lines of a stored list that an edit can tell apart, each by its id; null for another list, which is replaced whole. */
const linesById = (list: unknown): Row[] | null => (Array.isArray(list) && list.every((line) => isRow(line) && line.id != null) ? (list as Row[]) : null);

/** `kept` with `sent` over it, key by key: a weekday sent with only its start keeps its end, and a null takes the key out. */
const overKeys = (kept: Row, sent: Row): Row =>
  Object.fromEntries(
    Object.entries({ ...kept, ...sent }).flatMap(([key, value]) => (value === null ? [] : [[key, isRow(value) && isRow(kept[key]) ? { ...kept[key], ...value } : value]])),
  );

/**
 * `set` with what it leaves out inside a field: a line sent with its id keeps its stored fields, its
 * price among them (for another item only its quantity and notes), and a weekday that is not sent
 * keeps its hours. A line without an id is a new one, and a stored line that is not sent is removed,
 * which `notes` tells. A line sent without its id would lose the rest of itself, so it is refused; an
 * agent that may not read (`reads`) hears that of any new line beside unsent ones, not of a right guess.
 */
function keepInside(operation: string, set: Row, stored: Row, { reads, notes }: { reads: boolean; notes: string[] }): Row {
  const schema = agentSchema(operation);
  const keyed = keyedArguments(schema).filter((name) => isRow(set[name]));
  const merged = Object.entries(lineArguments(schema)).flatMap(([name, fields]) => {
    const before = linesById(stored[name]);
    if (!before || !Array.isArray(set[name])) return [];
    const sent = set[name] as unknown[];
    const left = before.filter((line) => !sent.some((one) => isRow(one) && one.id === line.id));
    const problems = sent.flatMap((one, index) => {
      if (!isRow(one)) return [];
      const field = `${name}[${index}].id`;
      if (one.id != null) return before.some((line) => line.id === one.id) ? [] : [{ field, problem: "is not a line of this record: leave the id out to add a line", allowed: before.map((line) => line.id) }];
      if (!reads && left.length) {
        const problem =
          "is missing, while the record has lines you did not send, which would be removed: send the id of every line to keep. A line you send with the id of one that is there changes that one, and it keeps every field you do not send";
        return [{ field, problem, allowed: left.map((line) => line.id) }];
      }
      const twin = left.find((line) => [...LINE_IS, "name"].some((what) => what !== "lineType" && line[what] && line[what] === one[what]));
      return twin ? [{ field, problem: `is missing, and this one is already line ${String(twin.id)}: send that id to change the line and keep what you leave out` }] : [];
    });
    if (problems.length) throw badArguments(problems);
    if (left.length) notes.push(`${name}: ${left.length} of the ${before.length} lines there were not sent, so they are removed.`);
    const lines = sent.map((one) => {
      const line = isRow(one) ? before.find((other) => other.id === one.id) : undefined;
      if (!line) return one;
      const another = LINE_IS.some((what) => (one as Row)[what] !== undefined && (one as Row)[what] !== line[what]);
      const kept = fields.filter((field) => field in line && (!another || KEPT_ANYWAY.includes(field)));
      return { ...Object.fromEntries(kept.map((field) => [field, line[field]])), ...(one as Row) };
    });
    return [[name, lines] as const];
  });
  return { ...set, ...Object.fromEntries(keyed.map((name) => [name, overKeys(isRow(stored[name]) ? (stored[name] as Row) : {}, set[name] as Row)])), ...Object.fromEntries(merged) };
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
async function savedBefore(service: AgentDispatch, grant: AgentGrant, operation: string, clientMutationId: string, args: Row) {
  const [key, asked] = clientMutationId.split(":");
  if (!asked) return null;
  const before = (await service.changeSavedAs(operation, clientMutationId)) ?? (await service.changeSavedAs(operation, `${key}:`));
  if (!before) return null;
  if (before.clientMutationId !== clientMutationId) {
    throw new RpcError({ status: 409, code: "IDEMPOTENCY_KEY_REUSED", message: "This retryKey already saved another change." });
  }
  const { result, notes } = shownAnswer(grant, before.result);
  const record = await recordNow(service, grant, operation, subjectOf(args), before.result);
  const idle = isSave(operation) ? sameVersion(args, before.result) && grant.canRead : sameVersion(args, before.result) || !before.logged;
  return {
    saved: !idle,
    ...(record ? { record } : {}),
    notes: [
      idle
        ? "An earlier call with this retryKey already went through: it found this done, and saved nothing."
        : `An earlier call with this retryKey already went through: this is its answer, and nothing was done twice. Other changes may have come after it${grant.canRead ? ", so read the record for how it is now" : ""}.`,
      ...notes,
    ],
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

/** Whether two texts say the same: spaces and dashes alone are no other value (+30 210 000 1111), nor are the seconds of a full minute, or a country in two letters. */
function saysTheSame(field: string, sent: unknown, kept: unknown) {
  const bare = (value: unknown) => String(value).replace(/[\s().-]/g, "").replace(/(T\d\d:\d\d):00$/, "$1");
  if (bare(sent) === bare(kept)) return true;
  const country = /country$/i.test(field) ? normalizeCountryToAlpha3(String(sent)) : null;
  return country != null && country === normalizeCountryToAlpha3(String(kept));
}

/**
 * Where among the saved lines each sent one is, or -1. A line is known by its id or, where a save
 * writes its lines anew, by its marks. Of the saved lines with its marks it is the one that has most of
 * what else was sent, for they need not come in the order they were sent; lines alike in that too are
 * taken in their order.
 */
function savedLines(sent: readonly unknown[], saved: readonly unknown[]): number[] {
  const found = sent.map((line) => (isRow(line) && line.id != null ? saved.findIndex((row) => isRow(row) && row.id === line.id) : -1));
  // As the save leaves a value: a number rounded, a text trimmed or in kleaf's own form.
  const same = (field: string, l: unknown, r: unknown) => (typeof l === "number" && typeof r === "number" ? Math.abs(l - r) < 0.01 : saysTheSame(field, l, r));
  const pairs = sent.flatMap((line, index) =>
    !isRow(line) || found[index]! >= 0
      ? []
      : saved.flatMap((row, at) => {
          if (!isRow(row) || found.includes(at)) return [];
          const both = Object.keys(line).filter((field) => field !== "id" && !isEmpty(line[field]) && field in row);
          const equal = both.filter((field) => same(field, line[field], row[field]));
          return both.some((field) => LINE_MARKS.includes(field) && !equal.includes(field)) ? [] : [{ index, at, equal: equal.length }];
        }),
  );
  for (const { index, at } of pairs.sort((l, r) => r.equal - l.equal || l.index - r.index || l.at - r.at)) {
    if (found[index]! < 0 && !found.includes(at)) found[index] = at;
  }
  return found;
}

/**
 * What kleaf saved otherwise than it was sent: a value it could not read and left out, a number that
 * came out another one, and one kept in another form, as a phone with its country code; in a line
 * too. `args` is what was saved of it, its lines with the fields they kept, and `result` the saved
 * record. An agent that may not read is told only of what it sent and lost.
 */
function savedOtherwise(grant: AgentGrant, operation: string, asked: Row, args: Row, result: Row): string[] {
  const after = shownTo(grant, result) as Row;
  const schema = agentSchema(operation);
  const shape = shapeOf(schema) ?? {};
  const [lost, numbers, forms]: string[][] = [[], [], []];
  const other = (field: string, sent: unknown, kept: unknown) => `${field} is ${JSON.stringify(kept)} (you sent ${JSON.stringify(sent)})`;
  const compareText = (field: string, name: string, sent: string, kept: unknown) => {
    if (!sent.trim()) return;
    if (isEmpty(kept)) lost.push(`${field} (you sent ${JSON.stringify(sent)})`);
    else if (typeof kept !== "object" && !saysTheSame(name, sent, kept)) forms.push(other(field, sent, kept));
  };
  for (const [name, sent] of Object.entries(asked)) {
    if (!(name in shape) || !(name in after) || isMoment(name, shape[name]!) || name === "id") continue;
    const kept = after[name];
    if (typeof sent === "number") {
      if (sent !== kept) numbers.push(other(name, sent, kept));
    } else if (typeof sent === "string") {
      compareText(name, name, sent, kept);
    } else if (Array.isArray(sent) && Array.isArray(kept)) {
      const found = savedLines(args[name] as unknown[], kept);
      sent.forEach((line, index) => {
        // A shown line leaves out its empty fields; the saved one says which it has.
        const [shown, saved] = [kept[found[index]!], (result[name] as unknown[])[found[index]!]];
        if (!isRow(line) || !isRow(shown) || !isRow(saved)) return;
        for (const field of lineArguments(schema)[name] ?? []) {
          const [was, is, path] = [line[field], shown[field], `${name}[${index}].${field}`];
          if (typeof was === "number" && typeof is === "number" && was !== is) numbers.push(other(path, was, is));
          if (typeof was === "string" && field in saved && field !== "id") compareText(path, field, was, is);
        }
      });
    }
  }
  const told = (what: string, all: string[]) => (all.length ? [`${what}: ${all.join(", ")}.`] : []);
  const gone = told("Not kept, because kleaf could not read it", lost);
  return !grant.canRead ? gone : [...gone, ...told("Saved otherwise than sent", numbers), ...told("Kept in kleaf's own form", forms)];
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

/** Whether the operation saves a record as it is sent (upsert…, saveReport); any other does something with one. */
const isSave = (operation: string) => /\.(upsert|save)/.test(operation);

/** Whether the record came back in the version it was sent in: a change always counts it up. */
const sameVersion = (args: Row, result: unknown) =>
  isRow(result) && result.id === args.id && typeof result.version === "number" && result.version === (args.expectedVersion ?? args.version);

/** Sends a change (or tries it, with `check`) and says what it did, and what is worth knowing about it. */
async function save(
  service: AgentDispatch,
  grant: AgentGrant,
  operation: string,
  args: Row,
  { asked, stored, notes, check = false }: { asked: Row; stored: Row | null; notes: string[]; check?: boolean },
) {
  const logged: LoggedChange[] = [];
  const result = await send(service, grant, operation, args, { check, logged });
  // An action that found its work done wrote nothing in History (not every save writes there). An edit that changes
  // nothing may write nothing either: whether it did is not told where reading is off, for it would answer a guess.
  const same = sameVersion(args, result);
  const idle = isSave(operation) ? same && (grant.canRead || !stored) : same || !logged.length;
  if (!check && !idle) await service.noteAgentChange(grant.grantId);
  const { result: after, notes: leftOut } = shownAnswer(grant, result, check);
  const compared = grant.canRead && isRow(after) && (!idle || stored);
  const changed = compared && stored ? changesBetween(shownTo(grant, stored) as Row, after) : undefined;
  // An answer that is the sale or order a payment or a return was recorded on is compared by that one.
  const recorded = (id: unknown, list: unknown) => (typeof id === "string" && Array.isArray(list) ? (list as Row[]).find((one) => one.id === id) : undefined);
  const back = isRow(result) ? recorded(result.returnId, result.returns) : undefined;
  // Where nothing was paid back, there is no way it was: its note says so.
  const saved = back ? { ...back, ...(back.refundMethod == null ? { refundMethod: asked.refundMethod } : {}) } : isRow(result) ? (recorded(result.paymentId, result.payments) ?? result) : result;
  const otherwise = isRow(saved) && (stored || !idle) ? savedOtherwise(grant, operation, asked, args, saved) : [];
  const record = check ? null : await recordNow(service, grant, operation, subjectOf(args), result);

  if (check) notes.unshift("This was only a check: nothing was saved, and a new id or number shown here is not kept. Send it again without check to save it.");
  const why = WHY_IDLE[operation];
  if (idle && !stored && !(why && grant.canRead)) notes.push(why ?? "This was done already: the result is what was there, and nothing you sent was used or saved.");
  notes.push(...otherwise);
  if (changed && !otherwise.length && !Object.keys(changed).length) notes.push("Nothing you sent differs from what the record already holds.");
  if (!idle || why) {
    const { now } = await service.businessNow();
    const read = (name: string, input: Row = {}) => service.dispatch(name, input, grant.changeSource) as Promise<never>;
    notes.push(...(await changeNotes(operation, { saved: result, asked, stored, read, now, seesPrices: grant.canSeePrices, may: (name) => operationsOf(grant).some((one) => one.operation === name), reads: grant.canRead, check })));
  }
  notes.push(...leftOut);
  return { saved: !check && !idle, ...(record ? { record } : {}), ...(changed ? { changed } : {}), ...(notes.length ? { notes } : {}), result: after };
}

export async function changeRecords(service: AgentDispatch, grant: AgentGrant, input: Record<string, any>) {
  const operation: string = input.operation;
  allowed(grant, operation, "change");
  const clientMutationId = identity(grant, input);
  const before = await savedBefore(service, grant, operation, clientMutationId, input.arguments);
  if (before) return before;
  // A copy in the form the bridge sends: it is changed below, and JSON holds no undefined.
  const args = JSON.parse(JSON.stringify(input.arguments)) as Row;
  const stored = await storedRecord(service, grant, operation, args.id);
  // Refused whatever the record holds: to name what would be lost is to tell what is there.
  if (stored && !grant.canRead) {
    throw badArguments([{ field: "operation", problem: `${operation} replaces the whole record, and you may not read what it holds: use update_record, with only the fields to change` }]);
  }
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
  const wrongTimes = offTheClock(agentSchema(operation), args, grant.timeZone);
  if (wrongTimes.length) throw badArguments(wrongTimes);
  const asked = { ...args };
  if (!grant.canSeePrices) keepHiddenFields(operation, args, stored);
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = clientMutationId;

  if (stored) await refuseSurprises(service, grant, operation, args, asked, stored);
  return save(service, grant, operation, args, { asked, stored, notes, check: input.check });
}

/**
 * The fields a sent one decides, so that the stored ones do not overrule it: an appointment that
 * moves or gets another length ends at another time, and a recurring expense or sale that gets
 * another repeat or date runs on or ends by it.
 */
const DECIDES: Record<string, readonly string[]> = {
  scheduledStart: ["scheduledEnd", "durationMinutes"],
  durationMinutes: ["scheduledEnd"],
  recurrence: ["isActive"],
  nextDueDate: ["isActive"],
};
/** The same for a field that now names another record: an appointment for another service costs what that one does. */
const DECIDES_ANEW: Record<string, readonly string[]> = { serviceId: ["totalPrice"] };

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
  const before = await savedBefore(service, grant, operation, clientMutationId, { id, version });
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
    // Lines with an id keep the prices that are not sent (keepInside); any other list would lose them.
    const field = moneyFieldIn(set) ?? moneyArguments(schema).inside.find((name) => name in set && !linesById(stored[name]));
    if (field) throw pricesOff(`This agent's grant does not allow seeing or setting prices, and ${field} holds them. Leave it out.`);
  }
  const wrongTimes = offTheClock(schema, set, grant.timeZone);
  if (wrongTimes.length) throw badArguments(wrongTimes);

  // What is paid of a sale or order is the sum of its payments: sent back, it would say that a changed total is paid too.
  const summed = Array.isArray(stored.payments) ? ["paidAmount", "paymentStatus"] : [];
  const kept = Object.keys(shape).flatMap((name) => {
    const value = storedField(stored, name);
    return value === undefined || summed.includes(name) ? [] : [[name, value] as const];
  });
  const notes: string[] = [];
  // A copy: what is fitted to the save below must not change the stored record it is compared with.
  const args: Row = { ...(JSON.parse(JSON.stringify({ ...Object.fromEntries(kept), ...keepInside(operation, set, stored, { reads: grant.canRead, notes }) })) as Row), id, expectedVersion: version };
  const decided = Object.keys(set)
    .flatMap((field) => [...(DECIDES[field] ?? []), ...(set[field] != null && set[field] !== storedField(stored, field) ? (DECIDES_ANEW[field] ?? []) : [])])
    .filter((name) => !(name in set));
  for (const name of decided) delete args[name];
  asSaved(operation, args);
  await readMoments(service, operation, args);
  args.clientMutationId = clientMutationId;
  await refuseSurprises(service, grant, operation, args, { ...Object.fromEntries(decided.map((name) => [name, undefined])), ...set }, stored);
  return save(service, grant, operation, args, { asked: set, stored, notes, check: input.check });
}
