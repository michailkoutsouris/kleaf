// An operation's arguments as an agent meets them: described in words it can follow, checked by
// name (the schema itself drops what it does not know, so a mistyped field would vanish without
// a word), and compared with what the grant hides. The schemas stay the one home of a field's
// type and bounds (src/shared/rpc-schemas); this only reads them.
import { z } from "zod";

import { RpcError } from "../lib/rpc-error";
import type { FieldProblem } from "../../../src/shared/errors";
import { rpcEntry, type RpcName } from "../../../src/shared/rpc-catalogue";
import { rpcSchemas } from "../../../src/shared/rpc-schemas";
import { isHidden } from "./agent-policy";

// The shared schemas may come from the window's copy of zod, so they are read by shape, not instanceof.
const defOf = (schema: z.ZodTypeAny) => (schema as unknown as { _def: Record<string, any> })._def;

/** The schema inside .optional(), .nullable(), .default(), .catch(), .refine() and .transform(). */
function inside(schema: z.ZodTypeAny): z.ZodTypeAny {
  for (let at = schema; ; ) {
    const next = defOf(at).innerType ?? defOf(at).schema;
    if (!next) return at;
    at = next;
  }
}

/** The fields of an object schema, or null when it is no object. */
export const shapeOf = (schema: z.ZodTypeAny): Record<string, z.ZodTypeAny> | null => {
  const def = defOf(inside(schema));
  return def.typeName === "ZodObject" ? def.shape() : null;
};

/** The arguments `operation` takes from an agent: its schema without the catalogue's `windowOnly` ones. */
export function agentSchema(operation: string): z.ZodTypeAny {
  const schema = rpcSchemas[operation as RpcName];
  const windowOnly = rpcEntry(operation)?.entry.windowOnly;
  if (!windowOnly?.length) return schema;
  const object = inside(schema) as z.AnyZodObject;
  if (typeof object.omit !== "function") throw new Error(`${operation}: windowOnly needs an object schema`);
  return object.omit(Object.fromEntries(windowOnly.map((name) => [name, true])));
}

/** Fields an agent never sends: the service gives a write its identity, and read_records does the paging. */
const SERVICE_FIELDS = new Set(["clientMutationId", "limit"]);

const VERSION_WORDS = "number (the version you read; needed when id names a record that is there)";

/** Whether `name` is a moment the operation takes as a number, which an agent gives as an ISO date-time. */
export const isMoment = (name: string, schema: z.ZodTypeAny) => name.endsWith("At") && defOf(inside(schema)).typeName === "ZodNumber";

/**
 * An operation's arguments in words an agent can follow, from its zod schema: a field ending in
 * "?" may be left out, and a field with a format says it (zod's .describe()). The schema itself
 * still validates the call.
 * shortcut: zod's own description walked by hand, three levels deep; reach for a JSON Schema
 * converter if agents start guessing at nested shapes.
 */
export function describeArguments(schema: z.ZodTypeAny, depth = 0, seesPrices = true): unknown {
  const at = inside(schema);
  const def = defOf(at);
  const said = defOf(schema).description ?? def.description;
  if (said) return said;
  switch (def.typeName) {
    case "ZodObject": {
      if (depth > 2) return "object";
      return Object.fromEntries(
        Object.entries(def.shape() as Record<string, z.ZodTypeAny>)
          .filter(([name]) => !SERVICE_FIELDS.has(name))
          .map(([name, field]) => {
            if (name === "expectedVersion") return [name, field, VERSION_WORDS] as const;
            if (isMoment(name, field)) return [name, field, "YYYY-MM-DDTHH:MM"] as const;
            return [name, field, describeArguments(field, depth + 1, seesPrices)] as const;
          })
          .filter(([name, , described]) => seesPrices || !isHidden(name, described === "number" ? 0 : null))
          .map(([name, field, described]) => [field.isOptional() ? `${name}?` : name, described]),
      );
    }
    case "ZodArray":
      return [describeArguments(def.type, depth + 1, seesPrices)];
    case "ZodEnum":
      return (def.values as string[]).join(" | ");
    case "ZodLiteral":
      return JSON.stringify(def.value);
    case "ZodUnion":
      return [...new Set((def.options as z.ZodTypeAny[]).map((option) => JSON.stringify(describeArguments(option, depth + 1, seesPrices))))]
        .map((text) => JSON.parse(text) as unknown)
        .map((option) => (typeof option === "string" ? option : JSON.stringify(option)))
        .join(" | ");
    case "ZodString":
      return "string";
    case "ZodNumber":
      return "number";
    case "ZodBoolean":
      return "boolean";
    case "ZodRecord":
      return "object";
    default:
      return "any";
  }
}

/**
 * The arguments of an operation that See prices hides: its `own` fields, and the ones that are a
 * list or an object with hidden fields `inside` it (a quote's items). Most saves replace the whole
 * record, so an agent that cannot see these must not edit a record with them unless they are kept.
 */
export function moneyArguments(schema: z.ZodTypeAny): { own: string[]; inside: string[] } {
  const all = describeArguments(schema);
  const kept = describeArguments(schema, 0, false) as Record<string, unknown>;
  if (!all || typeof all !== "object" || Array.isArray(all)) return { own: [], inside: [] };
  const names = (wanted: (name: string, described: unknown) => boolean) =>
    Object.entries(all).filter(([name, described]) => wanted(name, described)).map(([name]) => name.replace(/\?$/, ""));
  return {
    own: names((name) => !(name in kept)),
    inside: names((name, described) => name in kept && JSON.stringify(described) !== JSON.stringify(kept[name])),
  };
}

/** Every field in `value` the schema does not know, as paths: items[0].colour. */
export function unknownArguments(schema: z.ZodTypeAny, value: unknown, path = ""): string[] {
  const def = defOf(inside(schema));
  if (Array.isArray(value)) {
    return def.typeName === "ZodArray" ? value.flatMap((inner, index) => unknownArguments(def.type, inner, `${path}[${index}]`)) : [];
  }
  const shape = shapeOf(schema);
  if (!shape || !value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([name, inner]) => {
    const here = path ? `${path}.${name}` : name;
    return Object.prototype.hasOwnProperty.call(shape, name) ? unknownArguments(shape[name]!, inner, here) : [here];
  });
}

/** Every field path in `value`, a list's rows as one: items[].colour. */
export function fieldPaths(value: unknown, path = "", found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((inner) => fieldPaths(inner, `${path}[]`, found));
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      const here = path ? `${path}.${name}` : name;
      found.add(here);
      fieldPaths(inner, here, found);
    }
  }
  return found;
}

/** The problem of a field nothing takes, with the names it could have meant. */
export function unknownField(field: string, names: readonly string[]): FieldProblem {
  const meant = similar(field.slice(field.lastIndexOf(".") + 1), names);
  return { field, problem: `is not one of this operation's arguments${meant.length ? `. Did you mean ${meant.join(" or ")}?` : ""}` };
}

/** Refuses a call over its arguments, before anything is read or saved. */
export const badArguments = (fields: FieldProblem[]) =>
  new RpcError({
    status: 400,
    code: "VALIDATION_ERROR",
    message: `Invalid arguments: ${fields.map(({ field, problem }) => `${field} ${problem}`).join("; ")}`,
    details: { fields },
  });

const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** A text's pairs of letters, to compare names by. */
const pairs = (letters: string) => new Set(Array.from({ length: Math.max(letters.length - 1, 0) }, (_, at) => letters.slice(at, at + 2)));
/** Whether `short` is `long` with letters left out, from the first one on: qty of quantity. */
const shortens = (short: string, long: string) => {
  let at = 0;
  for (const letter of long) if (letter === short[at]) at++;
  return short.length > 1 && short[0] === long[0] && at === short.length;
};
/** Whether two names have the same letters in another order: emial and email. */
const swaps = (l: string, r: string) => [...l].sort().join("") === [...r].sort().join("");

/** The names most like `name`, best first: what a mistyped name could have meant. */
export function similar(name: string, names: readonly string[], most = 3): string[] {
  const letters = lettersOf(name);
  const wanted = pairs(letters);
  return names
    .map((candidate) => {
      const its = lettersOf(candidate);
      const has = pairs(its);
      const shared = [...wanted].filter((pair) => has.has(pair)).length;
      const score = (2 * shared) / Math.max(wanted.size + has.size, 1);
      return { candidate, score: swaps(letters, its) ? 1 : shortens(letters, its) || shortens(its, letters) ? Math.max(score, 0.5) : score };
    })
    .filter(({ score }) => score >= 0.5)
    .sort((l, r) => r.score - l.score)
    .slice(0, most)
    .map(({ candidate }) => candidate);
}

/** One argument of a tool, as its input schema (JSON Schema) declares it. */
interface ToolArgument {
  type?: "string" | "integer" | "boolean" | "object" | "array";
  description?: string;
  enum?: readonly string[];
  items?: ToolArgument;
  maxLength?: number;
  minimum?: number;
}

export interface ToolInput {
  type: "object";
  properties: Record<string, ToolArgument>;
  required?: readonly string[];
  additionalProperties: false;
}

/** A value some clients send as text: a list, an object, a number or yes/no written as JSON. */
function asDeclared(value: unknown, type: ToolArgument["type"]) {
  if (typeof value !== "string" || type === "string" || !type) return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

const isOfType = (value: unknown, type: ToolArgument["type"]) => {
  if (!type) return true;
  if (type === "array") return Array.isArray(value);
  if (type === "integer") return Number.isInteger(value);
  if (type === "object") return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  return typeof value === type;
};

function problemWith(value: unknown, { type, enum: allowed, items, maxLength, minimum }: ToolArgument, field: string): FieldProblem[] {
  if (!isOfType(value, type)) return [{ field, problem: `must be ${type === "integer" ? "a whole number" : /^[aeiou]/.test(type!) ? `an ${type}` : `a ${type}`}` }];
  if (allowed && !allowed.includes(value as string)) return [{ field, problem: `cannot be ${JSON.stringify(value)}`, allowed }];
  if (maxLength != null && (value as string).length > maxLength) return [{ field, problem: `must be at most ${maxLength} characters` }];
  if (minimum != null && (value as number) < minimum) return [{ field, problem: `must be at least ${minimum}` }];
  if (items && Array.isArray(value)) return value.flatMap((inner, index) => problemWith(inner, items, `${field}[${index}]`));
  return [];
}

/**
 * A tool call's input, checked against what the tool declares. The MCP SDK would check it too,
 * with a sentence of its own; checked here, every refusal has the one shape of agent-errors.ts.
 */
export function readInput({ properties, required = [] }: ToolInput, input: Record<string, unknown>): Record<string, any> {
  const names = Object.keys(properties);
  const given = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value != null).map(([name, value]) => [name, asDeclared(value, properties[name]?.type)]),
  );
  const problems = [
    ...required.filter((name) => !(name in given)).map((field) => ({ field, problem: "is required, and is missing" })),
    ...Object.entries(given).flatMap(([name, value]) => {
      if (properties[name]) return problemWith(value, properties[name], name);
      const meant = similar(name, names);
      return [{ field: name, problem: `is not one of this tool's arguments (${names.join(", ") || "it takes none"})${meant.length ? `. Did you mean ${meant[0]}?` : ""}` }];
    }),
  ];
  if (problems.length) throw badArguments(problems);
  return given;
}
