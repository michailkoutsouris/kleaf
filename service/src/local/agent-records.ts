// What an agent is handed of the records it reads: rows found, sorted and paged as it asked, in a
// form it can work with (one id, moments as ISO date-times, no empty fields in a list), and never
// so long that it fills the agent's own memory. Whatever is left out is said in the answer.
import { matchesFields, searchKey } from "../../../src/shared/search";
import { badArguments, similar } from "./agent-arguments";

/** The most rows a tool returns in one call; a larger `limit` is clamped to it. */
export const AGENT_ROW_CAP = 50;
/** About how long an answer of rows may be, in characters: some ten thousand words' worth. One record is never cut. */
export const ANSWER_MAX = 40_000;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * `value` as an agent reads it: a record's `id` is its public id, the one every operation takes
 * (some reads return the row's internal key there); a moment is an ISO date-time; and in a list a
 * field with nothing in it is left out.
 */
export function readable(value: unknown, inList = false): unknown {
  if (Array.isArray(value)) return value.map((inner) => readable(inner, true));
  if (!isRow(value)) return value;
  const { publicId, deletedAt, ...rest } = value;
  if (deletedAt != null) rest.deletedAt = deletedAt;
  if (typeof publicId === "string") delete rest.id;
  const record = typeof publicId === "string" ? { id: publicId, ...rest } : publicId === undefined ? rest : { publicId, ...rest };
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, inner]) => !(inList && inner === null))
      .map(([name, inner]) => [
        name,
        /(At|_at)$/.test(name) && typeof inner === "number" ? new Date(inner).toISOString() : readable(inner, inList),
      ]),
  );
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

/** Refuses a field no row of the lists has, naming the ones there are. */
function knownField(field: string, argument: string, lists: Row[][]) {
  const top = field.split(".")[0]!;
  const names = [...new Set(lists.flatMap((rows) => rows.flatMap((row) => Object.keys(row))))];
  if (!names.length || names.includes(top)) return;
  const meant = similar(top, names, 1);
  throw badArguments([{ field: `${argument}.${field}`, problem: `is not a field of these records${meant.length ? `. Did you mean ${meant[0]}?` : ""}`, allowed: names.sort() }]);
}

/** The lists in an answer: the answer itself, under "", or each one an object holds (a calendar's events). */
export function listsIn(answer: unknown): Record<string, unknown[]> {
  if (Array.isArray(answer)) return { "": answer };
  return Object.fromEntries(Object.entries(isRow(answer) ? answer : {}).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1])));
}

/**
 * The part of a read's answer the agent asked for: each of its lists is searched, sorted and paged
 * alike. `max` is the most rows the service gives this read, when it has one; `one` says the
 * answer is a single record, which comes with all of its lines.
 */
export function pageOf(answer: unknown, { query, where = {}, sort, fields, limit, offset = 0 }: ListOptions, { max, one }: { max?: number; one?: boolean } = {}): Page {
  const alone = Array.isArray(answer);
  const lists = one ? {} : listsIn(answer);
  const asked = { query, where: Object.keys(where).length ? where : undefined, sort, limit, offset: offset || undefined };
  const notes: string[] = [];
  if (!Object.keys(lists).length) {
    const wrong = Object.entries(asked).filter(([, value]) => value !== undefined);
    if (wrong.length) throw badArguments(wrong.map(([field]) => ({ field, problem: "works on a list, and this operation gives one record" })));
    return { result: fields && isRow(answer) ? pick(answer, fields) : answer, truncated: false, notes };
  }

  const all = Object.values(lists).map((rows) => rows.filter(isRow));
  for (const field of Object.keys(where)) knownField(field, "where", all);
  if (sort) knownField(sort.replace(/^-/, ""), "sort", all);
  for (const field of fields ?? []) knownField(field, "fields", all);

  const size = Math.min(limit ?? AGENT_ROW_CAP, AGENT_ROW_CAP);
  const totals: Record<string, number> = {};
  const pages: Record<string, unknown[]> = {};
  for (const [name, rows] of Object.entries(lists)) {
    const has = (field: string) => rows.some((row) => isRow(row) && field.split(".")[0]! in row);
    const conditions = Object.entries(where).filter(([field]) => has(field) || alone);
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
    const page = found.slice(offset, offset + size);
    pages[name] = fields && (alone || fields.some(has)) ? page.map((row) => (isRow(row) ? pick(row, fields) : row)) : page;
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

  const cut = Object.keys(pages).filter((name) => offset + pages[name]!.length < totals[name]!);
  const nextOffset = cut.length ? offset + Math.min(...cut.map((name) => pages[name]!.length)) : undefined;
  if (shortened) notes.push("Cut short to keep the answer small. Name the `fields` you need to get more rows a call.");
  if (nextOffset !== undefined) {
    notes.push(
      cut
        .map((name) => `${name ? `${name}: ` : ""}rows ${offset + 1} to ${offset + pages[name]!.length} of ${totals[name]}.`)
        .join(" ") + ` Send offset ${nextOffset} for the next ones, or narrow with query or where.`,
    );
  }
  const matched = Object.values(totals).some(Boolean);
  if (!matched) {
    const before = Object.values(lists).reduce((count, rows) => count + rows.length, 0);
    notes.push(before ? `None of the ${before} records matches your ${[query && "query", asked.where && "where"].filter(Boolean).join(" and ")}.` : "There are no such records.");
  } else if (Object.values(pages).every((rows) => !rows.length)) {
    notes.push(`offset ${offset} is past the last of them.`);
  }
  return {
    result: alone ? pages[""] : { ...(answer as Row), ...pages },
    total: alone ? totals[""] : totals,
    truncated: nextOffset !== undefined,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
    notes,
  };
}

/** The fields asked for, and always the id. */
function pick(row: Row, fields: string[]): Row {
  return Object.fromEntries(["id", ...fields].filter((field) => !isEmpty(at(row, field))).map((field) => [field, at(row, field)]));
}

/** What a save changed: each field that differs between the record before and after, from and to. */
export function changesBetween(before: Row, after: Row): Record<string, { from: unknown; to: unknown }> {
  // Every save counts the version up and may write a record's lines anew: what it did to those is no change.
  const own = /^(version|updatedAt|createdAt)$/;
  const text = (value: unknown) =>
    JSON.stringify(isEmpty(value) ? null : value, (name, inner) => (Array.isArray(value) && (name === "id" || own.test(name)) ? undefined : inner));
  return Object.fromEntries(
    Object.keys(after)
      .filter((name) => name in before && !own.test(name) && text(before[name]) !== text(after[name]))
      .map((name) => [name, { from: before[name] ?? null, to: after[name] ?? null }]),
  );
}

export { isEmpty };
