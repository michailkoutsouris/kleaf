// What an agent grant lets its agent do (#81): which operations exist for agents at all, which
// area's switch each one needs (both declared per RPC in the catalogue), and what See prices
// hides. The operations are the local service's RPCs, so an agent's call is validated,
// classified and recorded in History like the window's. Fail closed: an unknown name is refused.
import { toSnakeCase } from "drizzle-orm/casing";
import { z } from "zod";

import { AGENT_AREAS, type AgentArea } from "../../../src/shared/agent-access";
import { rpcEntry, type RpcName } from "../../../src/shared/rpc-catalogue";
import { rpcSchemas } from "../../../src/shared/rpc-schemas";

export { AGENT_AREAS };

export interface OperationPolicy {
  area: AgentArea;
  kind: "read" | "change";
  moneyOnly: boolean;
}

/**
 * The policy of the RPC `name` for agents, or null when no agent may call it: its module has no
 * area, or the catalogue (src/shared/rpc-catalogue.ts) marks it `agent: false`.
 */
export function operationPolicy(name: string): OperationPolicy | null {
  const found = rpcEntry(name);
  const area = found && found.entry.agent !== false ? (found.entry.area ?? found.module.area) : null;
  if (!found || !area) return null;
  return { area, kind: found.entry.kind === "write" ? "change" : "read", moneyOnly: found.entry.money === true };
}

/** The arguments `operation` takes from an agent: its schema without the catalogue's `windowOnly` ones. */
export function agentSchema(operation: string): z.ZodTypeAny {
  const schema = rpcSchemas[operation as RpcName];
  const windowOnly = rpcEntry(operation)?.entry.windowOnly;
  if (!windowOnly?.length) return schema;
  // The shared schemas come from the window's copy of zod, so it is read by shape, not instanceof; unwrap .refine()/.transform().
  let inner: unknown = schema;
  while (inner && typeof inner === "object" && "_def" in inner && (inner as { _def: { schema?: unknown } })._def.schema) {
    inner = (inner as { _def: { schema: unknown } })._def.schema;
  }
  const object = inner as z.AnyZodObject;
  if (typeof object?.omit !== "function") throw new Error(`${operation}: windowOnly needs an object schema`);
  return object.omit(Object.fromEntries(windowOnly.map((name) => [name, true])));
}

/** A grant's switches, as agent_grants stores them. */
export interface AgentPermissions {
  canRead: boolean;
  canChange: boolean;
  canSeePrices: boolean;
  areas: string[];
}

/** Why `grant` may not call the operation with this policy, or null when it may. */
export function refusal(grant: AgentPermissions, policy: OperationPolicy): string | null {
  if (!grant.areas.includes(policy.area)) return `This agent's grant does not include the ${policy.area} area.`;
  if (policy.kind === "read" && !grant.canRead) return "This agent's grant does not allow reading records.";
  if (policy.kind === "change" && !grant.canChange) return "This agent's grant does not allow adding or changing records.";
  if (policy.moneyOnly && !grant.canSeePrices) return "This agent's grant does not allow seeing prices.";
  return null;
}

/**
 * A field that holds money, by its name, in the window's camelCase or a History snapshot's
 * snake_case. Over-hiding is harmless here (paidAt, priceListId).
 */
const MONEY_FIELD =
  /price|cost|amount|total|subtotal|balance|paid|owed|outstanding|credit|debit|revenue|income|salary|wage|fee|deposit|margin|profit|value|cash|sales|charge|budget|spent|payment(?!_?(method|terms|type))|due(?!_?(date|at|mileage|items|follow))/i;

/** The numbers that are not money, by a word of their name: quantities, counts, times, measures and tax rates. */
const SAFE_NUMBER =
  /(^|_)(quantity|qty|stock|count|minutes|months|days|hours|nights|guests|mileage|version|at|time|year|order|number|reorder|point|vat_rate|percent|kg|cc|kw|rating|modulus|weights|min|warning|events|page|limit|offset|interval|weekdays)(_|$)|^rate$/;

/**
 * Whether See prices hides the field `name` holding `value`. Fail closed: a number is hidden
 * unless its name says it is not money, so a new money column is hidden before anyone lists it.
 */
export function isHidden(name: string, value: unknown): boolean {
  if (MONEY_FIELD.test(name)) return true;
  return typeof (Array.isArray(value) ? value[0] : value) === "number" && !SAFE_NUMBER.test(toSnakeCase(name));
}

/** `value` without the fields See prices hides, at any depth. */
export function withoutMoney(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMoney);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, inner]) => !isHidden(name, inner))
      .map(([name, inner]) => [name, withoutMoney(inner)]),
  );
}

/** The first field in `value` that See prices hides, at any depth, as a path. */
export function moneyFieldIn(value: unknown, path = ""): string | null {
  if (Array.isArray(value)) return value.map((inner, index) => moneyFieldIn(inner, `${path}[${index}]`)).find(Boolean) ?? null;
  if (!value || typeof value !== "object") return null;
  for (const [name, inner] of Object.entries(value)) {
    const here = path ? `${path}.${name}` : name;
    if (inner != null && isHidden(name, inner)) return here;
    const deeper = moneyFieldIn(inner, here);
    if (deeper) return deeper;
  }
  return null;
}

/**
 * `value` with every list cut to `cap` rows, and whether any was cut. A record's `id` is its
 * public id, the one every operation takes: some reads return the row's internal key there.
 */
export function capRows(value: unknown, cap: number): { value: unknown; truncated: boolean } {
  let truncated = false;
  const walk = (inner: unknown): unknown => {
    if (Array.isArray(inner)) {
      if (inner.length > cap) truncated = true;
      return inner.slice(0, cap).map(walk);
    }
    if (!inner || typeof inner !== "object") return inner;
    const record = Object.fromEntries(
      Object.entries(inner).map(([name, deeper]) => [name, walk(deeper)]),
    );
    if (typeof record.publicId === "string") record.id = record.publicId;
    return record;
  };
  return { value: walk(value), truncated };
}

/** Fields the local service fills in itself: an agent does not send them. */
const SERVICE_FIELDS = new Set(["clientMutationId"]);

/**
 * An operation's arguments in words an agent can follow, from its zod schema: a field ending in
 * "?" may be left out. The schema itself still validates the call.
 * shortcut: zod's own description walked by hand, three levels deep; reach for a JSON Schema
 * converter if agents start guessing at nested shapes.
 */
export function describeArguments(schema: z.ZodTypeAny, depth = 0, seesPrices = true): unknown {
  const def = (schema as unknown as { _def: Record<string, any> })._def;
  switch (def.typeName) {
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
    case "ZodCatch":
      return describeArguments(def.innerType, depth, seesPrices);
    case "ZodEffects":
      return describeArguments(def.schema, depth, seesPrices);
    case "ZodObject": {
      if (depth > 2) return "object";
      const shape = def.shape() as Record<string, z.ZodTypeAny>;
      return Object.fromEntries(
        Object.entries(shape)
          .filter(([name]) => !SERVICE_FIELDS.has(name))
          .map(([name, field]) => [name, field, describeArguments(field, depth + 1, seesPrices)] as const)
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
 * The arguments of an operation that See prices hides: its `own` fields, and whether a list or
 * an object inside it has any (`inner`). Most saves replace the whole record, so an agent that
 * cannot see these must not edit a record with them unless they are kept for it.
 */
export function moneyArguments(schema: z.ZodTypeAny): { own: string[]; inner: boolean } {
  const all = describeArguments(schema);
  const shown = describeArguments(schema, 0, false);
  if (!all || typeof all !== "object" || Array.isArray(all)) return { own: [], inner: false };
  const kept = shown as Record<string, unknown>;
  const own = Object.keys(all).filter((name) => !(name in kept));
  const inner = Object.entries(all).some(([name, described]) => name in kept && JSON.stringify(described) !== JSON.stringify(kept[name]));
  return { own: own.map((name) => name.replace(/\?$/, "")), inner };
}
