// What an agent grant lets its agent do (#81): which operations exist for agents at all, which
// area's switch each one needs (both declared per RPC in the catalogue), and what See prices
// hides. The operations are the local service's RPCs, so an agent's call is validated,
// classified and recorded in History like the window's. Fail closed: an unknown name is refused.
import { toSnakeCase } from "drizzle-orm/casing";

import type { AgentArea } from "../../../src/shared/agent-access";
import type { NotAllowedDetails } from "../../../src/shared/errors";
import { rpcEntry } from "../../../src/shared/rpc-catalogue";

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

/** A grant's switches, as agent_grants stores them. */
export interface AgentPermissions {
  canRead: boolean;
  canChange: boolean;
  canSeePrices: boolean;
  areas: string[];
}

/** Why `grant` may not call the operation with this policy, or null when it may. */
export function refusal(grant: AgentPermissions, policy: OperationPolicy): { message: string; details: NotAllowedDetails } | null {
  const no = (what: string, details: NotAllowedDetails) => ({ message: `This agent's grant does not ${what}.`, details });
  if (!grant.areas.includes(policy.area)) return no(`include the ${policy.area} area`, { why: "area_off", area: policy.area });
  if (policy.kind === "read" && !grant.canRead) return no("allow reading records", { why: "reading_off" });
  if (policy.kind === "change" && !grant.canChange) return no("allow adding or changing records", { why: "changing_off" });
  if (policy.moneyOnly && !grant.canSeePrices) return no("allow seeing prices", { why: "prices_off", whole: true });
  return null;
}

/**
 * A field that holds money, by its name, in the window's camelCase or a History snapshot's
 * snake_case. Over-hiding is harmless here (paidAt, priceListId).
 */
const MONEY_FIELD =
  /price|cost|amount|total|subtotal|balance|paid|owed|outstanding|credit|debit|revenue|income|salary|wage|fee|deposit|margin|profit|value|cash|sales|charge|budget|spent|refund|payment(?!_?(method|terms|type))|due(?!_?(date|at|mileage|items|follow))/i;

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

/** Whether `value` holds anything See prices hides, at any depth. */
export const hasHidden = (value: unknown): boolean => moneyFieldIn(value) !== null;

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
