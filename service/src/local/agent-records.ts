// What an agent is handed of the records it reads: rows found, sorted and paged as it asked, in a
// form it can work with (one id, moments as ISO date-times, no empty fields in a list), and never
// so long that it fills the agent's own memory. Whatever is left out is said in the answer.
import { wallClockInTimeZone } from "../../../src/shared/business-dates";
import { safeNormalizePublicId } from "../../../src/shared/public-ids";
import { matchesFields, searchKey } from "../../../src/shared/search";
import { badArguments, similar } from "./agent-arguments";

/** The most rows a tool returns in one call; a larger `limit` is clamped to it. */
export const AGENT_ROW_CAP = 50;
/** About how long an answer of rows may be, in characters: some ten thousand words' worth. One record is never cut. */
export const ANSWER_MAX = 40_000;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** A moment stored in UTC, as a read gives it. */
const UTC_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** A moment as the business's clock shows it, YYYY-MM-DDTHH:MM:SS: the form an agent writes one in, too. */
function onTheClock(at: number, timeZone: string) {
  const { year, month, day, hour, minute, second } = wallClockInTimeZone(timeZone, at);
  const two = (part: number) => String(part).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(second)}`;
}

/**
 * `value` as an agent reads it: a record's `id` is its public id, the one every operation takes
 * (some reads return the row's internal key there); a moment is a date-time on the business's own
 * clock, as every other date and time in kleaf is; and in a list a field with nothing in it is left out.
 */
export function readable(value: unknown, timeZone: string, inList = false): unknown {
  if (typeof value === "string" && UTC_MOMENT.test(value)) return onTheClock(Date.parse(value), timeZone);
  if (Array.isArray(value)) return value.map((inner) => readable(inner, timeZone, true));
  if (!isRow(value)) return value;
  const { publicId, deletedAt, ...rest } = value;
  if (deletedAt != null) rest.deletedAt = deletedAt;
  if (typeof publicId === "string") delete rest.id;
  const record = typeof publicId === "string" ? { id: publicId, ...rest } : publicId === undefined ? rest : { publicId, ...rest };
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, inner]) => !(inList && inner === null))
      .map(([name, inner]) => [name, /(At|_at)$/.test(name) && typeof inner === "number" ? onTheClock(inner, timeZone) : readable(inner, timeZone, inList)]),
  );
}

/**
 * Of an answer only what a next change needs, for a grant that may not read: ids, versions and
 * document numbers. A `check` saved nothing, so its versions are of no use, and one that did not
 * count up would tell the agent that the value it tried is the one there.
 */
export function idsOnly(value: unknown, check = false): unknown {
  if (Array.isArray(value)) return value.map((inner) => idsOnly(inner, check)).filter((inner) => !isEmpty(inner));
  if (!isRow(value)) return undefined;
  const { publicId, ...rest } = value;
  const shown = Object.entries(typeof publicId === "string" ? { ...rest, id: publicId } : rest).flatMap(([name, inner]) => {
    const kept = (name === "version" && !check) || name === "documentNumber" || (/^id$|Id$/.test(name) && safeNormalizePublicId(inner) === inner);
    if (kept) return inner == null ? [] : [[name, inner] as const];
    const deeper = idsOnly(inner, check);
    return isEmpty(deeper) ? [] : [[name, deeper] as const];
  });
  return shown.length ? Object.fromEntries(shown) : undefined;
}

/** The texts anywhere in a row, its lines' included. */
const textsOf = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(textsOf) : [];

/**
 * Whether the texts hold what `query` looks for: the phrase, or each of its words somewhere, folded
 * as every search folds them (src/shared/search.ts); a phone number is found however it is spaced.
 */
export function matchesQuery(texts: readonly (string | null | undefined)[], query: string): boolean {
  const fields = [...texts];
  if (matchesFields(fields, query)) return true;
  const digits = query.replace(/\D/g, "");
  if (digits.length >= 6 && /^[\d\s+().\-/]+$/.test(query)) return fields.some((text) => (text ?? "").replace(/\D/g, "").includes(digits));
  const words = query.split(/\s+/).filter(Boolean);
  // One letter or digit is somewhere in almost every id: alone it has to be a word of its own ("Item 7").
  const own = (word: string) => fields.some((text) => (text ?? "").split(/[^\p{L}\p{N}]+/u).some((part) => searchKey(part) === searchKey(word)));
  return words.length > 1 && words.every((word) => (word.length > 1 ? matchesFields(fields, word) : own(word)));
}

/** The value at a dotted path; through a list, every row's: items.name. */
function at(row: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, name) => {
    if (Array.isArray(value)) return value.flatMap((inner) => (isRow(inner) ? (inner[name] ?? []) : []));
    return isRow(value) ? value[name] : undefined;
  }, row);
}

const isEmpty = (value: unknown) => value == null || value === "" || (Array.isArray(value) && !value.length);

function matches(value: unknown, wanted: unknown): boolean {
  if (Array.isArray(wanted)) return wanted.some((one) => matches(value, one));
  if (wanted === null) return isEmpty(value);
  if (Array.isArray(value)) return value.some((inner) => matches(inner, wanted));
  if (isRow(wanted)) {
    if (isEmpty(value)) return false;
    const { min, max } = wanted;
    // A moment on the last day is within it: "2026-12-31T10:00" is not past "2026-12-31".
    const upTo = typeof value === "string" && typeof max === "string" ? value.slice(0, max.length) : value;
    return (min == null || (value as string) >= (min as string)) && (max == null || (upTo as string) <= (max as string));
  }
  if (typeof value === "string" && typeof wanted === "string") return searchKey(value) === searchKey(wanted);
  return value === wanted || (typeof wanted === "boolean" && !wanted && value == null);
}

/** What a stored date or moment starts with, and what a range over them has to be written like. */
const DATE_LIKE = /^\d{4}-\d{2}(-\d{2}|$)/;

/** Refuses a range no row could be held against: with other words than min and max, or a bound of another type than the field. */
function checkRange(field: string, wanted: unknown, values: readonly unknown[]) {
  if (Array.isArray(wanted)) return wanted.forEach((one) => checkRange(field, one, values));
  if (!isRow(wanted)) return;
  const other = Object.keys(wanted).filter((name) => name !== "min" && name !== "max");
  if (other.length || !Object.keys(wanted).length) {
    throw badArguments([{ field: `where.${field}`, problem: `is a range, which takes min, max or both${other.length ? `, not ${other.join(", ")}` : ""}`, allowed: ["min", "max"] }]);
  }
  const held = values[0];
  for (const [name, bound] of Object.entries(wanted)) {
    if (bound == null || held === undefined) continue;
    const dates = typeof held === "string" && DATE_LIKE.test(held);
    if (typeof bound !== typeof held || (dates && !DATE_LIKE.test(bound as string))) {
      throw badArguments([{ field: `where.${field}.${name}`, problem: `must be ${dates ? "a date written YYYY-MM-DD" : `a ${typeof held}`}, as this field holds` }]);
    }
  }
}

/** Why no row has what a condition asks for: what its field holds instead. */
function neverHeld(field: string, wanted: unknown, values: readonly unknown[]): string {
  const held = [...new Set(values)];
  if (!held.length) return `${field} is empty in every one of them.`;
  const some = held.slice(0, 12).map((value) => JSON.stringify(value)).join(", ");
  return `None has ${field} ${JSON.stringify(wanted)}. It holds ${held.length > 12 ? `${some} and ${held.length - 12} more` : some}.`;
}

function compare(l: unknown, r: unknown) {
  if (typeof l === "number" && typeof r === "number") return l - r;
  return String(l).localeCompare(String(r));
}

/** How an agent asks for a list: which rows, in what order, which of their fields, and which part. */
export interface ListOptions {
  query?: string;
  /** Field (or dotted path) to a value, a list of values, {min, max}, or null for an empty field. */
  where?: Record<string, unknown>;
  /** A field to sort by; "-field" for the largest or latest first. */
  sort?: string;
  fields?: string[];
  limit?: number;
  offset?: number;
}

export interface Page {
  result: unknown;
  /** How many rows matched, before the page was cut; by list when the read gives several. */
  total?: number | Record<string, number>;
  truncated: boolean;
  nextOffset?: number;
  notes: string[];
}

/** The field itself of a dotted path. */
const topOf = (field: string) => field.split(".")[0]!;

/** Refuses a field no list has, naming the ones there are, in the lists and `beside` them. Of a list with no rows the fields are not known. */
function knownField(field: string, argument: string, lists: Record<string, readonly string[]>, beside: readonly string[] = []) {
  const top = topOf(field);
  const names = [...new Set([...Object.values(lists).flat(), ...beside])];
  if (names.includes(top) || Object.values(lists).some((its) => !its.length)) return;
  const meant = similar(top, names, 1);
  throw badArguments([{ field: `${argument}.${field}`, problem: `is not a field of these records${meant.length ? `. Did you mean ${meant[0]}?` : ""}`, allowed: names.sort() }]);
}

/** The lists in an answer: the answer itself, under "", or each one an object holds (a calendar's events). */
export function listsIn(answer: unknown): Record<string, unknown[]> {
  if (Array.isArray(answer)) return { "": answer };
  return Object.fromEntries(Object.entries(isRow(answer) ? answer : {}).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1])));
}

const namesOf = (row: Row) => Object.keys(row).map((name) => (name === "publicId" ? "id" : name));

/** The fields the rows of each list in an answer have, before `readable` leaves the empty ones out: a field nobody filled in is still one. */
export const fieldsOf = (answer: unknown): Record<string, string[]> =>
  Object.fromEntries(Object.entries(listsIn(answer)).map(([name, rows]) => [name, [...new Set(rows.filter(isRow).flatMap(namesOf))]]));

/**
 * The part of a read's answer the agent asked for: each of its lists is searched, sorted and paged
 * alike. In an answer that holds more than its rows, `fields` may also name a list (events, or
 * events.title for one field of its rows) and what stands beside the lists (its currency).
 * `max` is the most rows the service gives this read, when it has one; `one` says the
 * answer is a single record, which comes with all of its lines; `names` are the fields its rows
 * have (fieldsOf), when some were left out of `answer`.
 */
export function pageOf(
  answer: unknown,
  { query, where = {}, sort, fields, limit, offset = 0 }: ListOptions,
  { max, one, names = fieldsOf(answer) }: { max?: number; one?: boolean; names?: Record<string, string[]> } = {},
): Page {
  const alone = Array.isArray(answer);
  const inRows = (field: string) => Object.values(names).some((its) => its.includes(topOf(field)));
  const all = one ? {} : listsIn(answer);
  const ofList = (field: string) => !alone && !inRows(field) && topOf(field) in all;
  /** The parts of the answer beside its lists that `fields` names. */
  const parts = one || !isRow(answer) ? [] : (fields ?? []).filter((field) => !inRows(field) && !ofList(field) && topOf(field) in answer);
  /** What `fields` asks of one list's rows, "" for all of a row. */
  const ofRows = (name: string) =>
    (fields ?? []).flatMap((field) => (names[name]!.includes(topOf(field)) ? [field] : ofList(field) && topOf(field) === name ? [field.slice(name.length + 1)] : []));
  /** Once a list or a part is named, only what is named comes. */
  const chosen = parts.length > 0 || (fields ?? []).some(ofList);
  const lists = Object.fromEntries(Object.entries(all).filter(([name]) => !chosen || ofRows(name).length));
  const namesHere = Object.fromEntries(Object.entries(names).filter(([name]) => name in lists));
  const asked = { query, where: Object.keys(where).length ? where : undefined, sort, limit, offset: offset || undefined };
  const notes: string[] = [];
  if (!Object.keys(lists).length) {
    const wrong = Object.entries(asked).filter(([, value]) => value !== undefined);
    if (wrong.length) throw badArguments(wrong.map(([field]) => ({ field, problem: `works on a list, and ${parts.length ? "the fields you name are in none" : "this operation gives one record"}` })));
    if (parts.length) return { result: pick(answer as Row, parts), truncated: false, notes };
    if (isRow(answer)) for (const field of fields ?? []) knownField(field, "fields", { "": namesOf(answer) });
    return { result: fields && isRow(answer) ? pick(answer, fields) : answer, truncated: false, notes };
  }

  const rowsOfAll = Object.values(lists).flatMap((rows) => rows.filter(isRow));
  /** Every value a field of the rows holds. */
  const heldBy = (rows: readonly unknown[], field: string) => rows.flatMap((row) => [at(row, field)].flat()).filter((value) => !isEmpty(value) && typeof value !== "object");
  for (const [field, wanted] of Object.entries(where)) {
    knownField(field, "where", namesHere);
    checkRange(field, wanted, heldBy(rowsOfAll, field));
  }
  if (sort) knownField(sort.replace(/^-/, ""), "sort", namesHere);
  for (const field of fields ?? []) {
    if (ofList(field)) {
      const [name, ...path] = field.split(".");
      if (path.length) knownField(path.join("."), `fields.${name}`, { [name!]: names[name!]! });
    } else if (!parts.includes(field)) knownField(field, "fields", names, isRow(answer) ? namesOf(answer) : []);
  }

  const size = Math.min(limit ?? AGENT_ROW_CAP, AGENT_ROW_CAP);
  const left = new Set<string>();
  const totals: Record<string, number> = {};
  const pages: Record<string, unknown[]> = {};
  /** The lists a condition was held against and left nothing of. */
  const emptied: string[] = [];
  for (const [name, rows] of Object.entries(lists)) {
    const has = (field: string) => names[name]!.includes(topOf(field));
    const conditions = Object.entries(where).filter(([field]) => has(field));
    let found = rows.filter(
      (row) => (!query || matchesQuery(textsOf(row), query)) && conditions.every(([field, wanted]) => matches(at(row, field), wanted)),
    );
    if (sort) {
      const field = sort.replace(/^-/, "");
      const turn = sort.startsWith("-") ? -1 : 1;
      if (has(field)) {
        found = [...found].sort((l, r) => {
          const [a, b] = [at(l, field), at(r, field)];
          return isEmpty(a) || isEmpty(b) ? Number(isEmpty(a)) - Number(isEmpty(b)) : turn * compare(a, b);
        });
      }
    }
    totals[name] = found.length;
    if (rows.length && !found.length && conditions.length) emptied.push(name);
    const page = found.slice(offset, offset + size);
    const wanted = ofRows(name);
    pages[name] = page.map((row) => (isRow(row) && wanted.length && !wanted.includes("") ? pick(row, wanted) : isRow(row) ? withoutLong(row, left) : row));
    if (max != null && rows.length >= max) notes.push(`kleaf gives only the ${max} newest rows here: narrow the operation's own arguments to reach older ones.`);
  }

  // The longest list gives way first, a row at a time, and never its last one.
  const lengths = Object.fromEntries(Object.entries(pages).map(([name, rows]) => [name, rows.map((row) => JSON.stringify(row).length + 1)]));
  const sum = (sizes: number[]) => sizes.reduce((total, one) => total + one, 0);
  let length = sum(Object.values(lengths).flat());
  let shortened = false;
  while (length > ANSWER_MAX) {
    const longest = Object.keys(pages).filter((name) => pages[name]!.length > 1).sort((l, r) => sum(lengths[r]!) - sum(lengths[l]!))[0];
    if (longest === undefined) break;
    pages[longest]!.pop();
    length -= lengths[longest]!.pop()!;
    shortened = true;
  }

  if (left.size) notes.push(`Left out of a list: ${[...left].join(", ")}. Name them in fields, or read one record, to see them.`);
  const cut = Object.keys(pages).filter((name) => offset + pages[name]!.length < totals[name]!);
  const nextOffset = cut.length ? offset + Math.min(...cut.map((name) => pages[name]!.length)) : undefined;
  if (shortened) notes.push("Cut short to keep the answer small. Name the `fields` you need to get more rows a call.");
  if (nextOffset !== undefined) {
    notes.push(
      cut
        .map((name) => `${name ? `${name}: ` : ""}rows ${offset + 1} to ${offset + pages[name]!.length} of ${totals[name]}.`)
        .join(" ") + ` Send offset ${nextOffset} for the next ones, or narrow the search.`,
    );
  }
  const unused = Object.keys(where).filter((field) => !Object.values(namesHere).some((its) => its.includes(topOf(field))) && Object.values(namesHere).some((its) => its.length));
  if (unused.length) notes.push(`Not used, because no record here has it: ${unused.map((field) => `where.${field}`).join(", ")}.`);
  const matched = Object.values(totals).some(Boolean);
  const missed = matched ? emptied : Object.keys(lists);
  if (missed.length) {
    const rows = missed.flatMap((name) => lists[name]!);
    const asking = [query && "query", asked.where && "where"].filter(Boolean).join(" and ");
    notes.push(rows.length ? `None of the ${rows.length} records${matched ? ` in ${missed.join(" and ")}` : ""} matches your ${asking}.` : "There are no such records.");
    for (const [field, wanted] of Object.entries(where)) {
      if (rows.length && !rows.some((row) => matches(at(row, field), wanted))) notes.push(neverHeld(field, wanted, heldBy(rows, field)));
    }
  } else if (Object.values(pages).every((rows) => !rows.length)) {
    notes.push(`offset ${offset} is past the last of them.`);
  }
  // What stands beside the lists, or in one the condition does not fit, is still about everything.
  const given: Row = alone ? {} : chosen ? { ...pick(answer as Row, parts), ...lists } : (answer as Row);
  const whole = Object.entries(given).flatMap(([name, value]) => {
    const narrowed = name in lists && (query || Object.keys(where).some((field) => names[name]!.includes(topOf(field))));
    return narrowed || isEmpty(value) || (typeof value !== "object" && typeof value !== "number") ? [] : [name];
  });
  if (whole.length && (query || asked.where)) notes.push(`Your ${query ? "query" : "where"} does not narrow ${whole.join(", ")}: ${whole.length > 1 ? "those are" : "that is"} of everything.`);
  return {
    result: alone ? pages[""] : chosen ? { ...pick(answer as Row, parts), ...pages } : { ...(answer as Row), ...pages },
    total: alone ? totals[""] : totals,
    truncated: nextOffset !== undefined,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
    notes,
  };
}

/** What the business prints on its documents, the same on every row: too long to repeat in a list. */
const LONG_FIELDS = ["issuerSnapshot", "notice"];

/** `row` without its long fields, which are noted in `left`. */
function withoutLong(row: Row, left: Set<string>): Row {
  const long = LONG_FIELDS.filter((name) => !isEmpty(row[name]));
  if (!long.length) return row;
  long.forEach((name) => left.add(name));
  return Object.fromEntries(Object.entries(row).filter(([name]) => !long.includes(name)));
}

/** The fields asked for, and always the id. */
function pick(row: Row, fields: string[]): Row {
  return Object.fromEntries(["id", ...fields].filter((field) => !isEmpty(at(row, field))).map((field) => [field, at(row, field)]));
}

/** What a save did to a field: its value before and after, or for a list the rows it lost and gained. */
export type FieldChange = { from: unknown; to: unknown } | { removed: unknown[]; added: unknown[]; unchanged: number };

/** What a save changed: each field that differs between the record before and after. */
export function changesBetween(before: Row, after: Row): Record<string, FieldChange> {
  // Every save counts the version up and may write a record's lines anew: what it did to those is no change.
  const own = /^(version|updatedAt|createdAt)$/;
  const text = (value: unknown, inList = false) =>
    JSON.stringify(isEmpty(value) ? null : value, (name, inner) => (inList && (name === "id" || own.test(name)) ? undefined : inner));
  const changes = Object.keys(after).flatMap((name): Array<[string, FieldChange]> => {
    const [from, to] = [before[name] ?? null, after[name] ?? null];
    if (!(name in before) || own.test(name)) return [];
    if (!Array.isArray(from) || !Array.isArray(to)) return text(from) === text(to) ? [] : [[name, { from, to }]];
    // Rows that are the same on both sides are only counted.
    const removed = [...from];
    const added = to.filter((row) => {
      const same = removed.findIndex((one) => text(one, true) === text(row, true));
      if (same >= 0) removed.splice(same, 1);
      return same < 0;
    });
    return removed.length || added.length ? [[name, { removed, added, unchanged: to.length - added.length }]] : [];
  });
  return Object.fromEntries(changes);
}

export { isEmpty };
