// The tools an agent grant allows, each a thin declarative wrapper over one
// RPC. They run only through the local service's dispatch, with the grant's
// change source, so validation, the read/mutation classification and History
// attribution apply. No raw SQL, no file access.
// A grant's switches decide what its agent reaches (agent-policy.ts, #81): catalog search and the
// stock summary are the two list tools (listTool); every other operation goes through
// list_operations, read_records and change_records. Every tool is declared the same way, with
// its own `run`, and every list is cut by capRows: at most AGENT_ROW_CAP rows a call (story 136).
import { toSnakeCase } from "drizzle-orm/casing";
import { randomUUID } from "node:crypto";

import { isRpcError, RpcError } from "../lib/rpc-error";
import type { RpcResult } from "../routes/registry";
import type { ChangeSource } from "../routes/types";
import { searchKey } from "../../../src/shared/search";
import { rpcSchemas } from "../validation";
import { rpcEntry, RPC_NAMES, type RpcName } from "../../../src/shared/rpc-catalogue";
import {
  AGENT_AREAS,
  capRows,
  describeArguments,
  moneyArguments,
  moneyFieldIn,
  operationPolicy,
  refusal,
  withoutMoney,
  type AgentPermissions,
} from "./agent-policy";
import { APP_NAME } from "../../../desktop/layout.mjs";
import packageJson from "../../../package.json";

export interface AgentToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool's input, as MCP lists it. */
  input_schema: { type: "object"; properties: Record<string, unknown>; additionalProperties?: boolean };
  /** MCP tool annotations: hints for the agent's client, never a permission. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** The one RPC a list tool reads; the general tools name theirs in a call. */
  rpc?: string;
  /** Runs a call the grant's token was already checked for. */
  run: (service: AgentDispatch, grant: AgentGrant, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

/**
 * What every agent call gets while kleaf is locked, closed or has its local
 * connector off. The bridge answers with it when it can't reach the app.
 */
export const LOCKED_MESSAGE =
  "kleaf is locked. Open kleaf and unlock the business file, with the local connector on in Settings > Agents.";

/** What a connection from another user account on the computer is told. On Windows the pipe server says it (native/agent-pipe.c). */
export const OTHER_USER_MESSAGE = "kleaf refused this connection: it comes from another user account on this computer.";

/**
 * What the Windows bridge answers when the connector's pipe exists but is closed to it: the pipe
 * is kept to one sign-in, so an agent started in another session of the same account cannot open it.
 */
export const OTHER_SESSION_MESSAGE =
  "kleaf is open in another Windows sign-in session of this user account, which this agent cannot reach. Start the agent in the same session as kleaf.";

/** What an agent's client is told about the server behind the bridge: the app's name and version. */
export const MCP_SERVER_INFO = { name: APP_NAME, version: packageJson.version };

/** The most rows a tool returns in one call; a larger `limit` is clamped to it. */
export const AGENT_ROW_CAP = 50;
const DEFAULT_ROWS = 20;
/** The longest search a list tool takes. */
const QUERY_MAX = 200;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// A change may overwrite what a record held: the agent's client is told so, and may ask its person first.
const CHANGES = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const OPERATION_INPUT = {
  type: "object" as const,
  properties: {
    operation: { type: "string", maxLength: 100, description: "An operation's name from list_operations, such as customers.listCustomers." },
    arguments: { type: "object", description: "The operation's arguments, as list_operations describes them." },
  },
  required: ["operation"],
  additionalProperties: false,
};

type AgentGrant = AgentPermissions & { grantId: string; changeSource: ChangeSource };

type AgentDispatch = {
  authorizeAgent(token: string, clientLabel?: string | null): Promise<AgentGrant>;
  dispatch(name: string, args: unknown, changeSource: ChangeSource): Promise<unknown>;
  noteAgentChange(grantId: string): Promise<void>;
};

const refuse = (message: string) => new RpcError({ status: 403, code: "AGENT_NOT_ALLOWED", message });

/** The policy of `operation` for this grant; throws with the reason when the grant does not allow it. */
function allowed(grant: AgentGrant, operation: string, kind: "read" | "change") {
  const policy = operationPolicy(operation);
  if (!policy) throw refuse(`No agent may use ${operation || "that operation"}. list_operations shows what this grant allows.`);
  if (policy.kind !== kind) {
    throw refuse(`${operation} ${policy.kind === "read" ? "reads records: use read_records" : "changes records: use change_records"}.`);
  }
  const reason = refusal(grant, policy);
  if (reason) throw refuse(`${reason} The person who runs kleaf can change it in Settings > Agents.`);
  return policy;
}

/**
 * An agent that cannot see prices edits a record without them, and a save replaces the record.
 * So the stored record's hidden fields are put back into `args`; where that cannot be done
 * (the hidden fields are inside lines, or the record cannot be read by its id) the edit is refused.
 * shortcut: lines are not merged, so priced documents need See prices to edit; merge lines by id if that is asked for.
 */
async function keepHiddenFields(service: AgentDispatch, grant: AgentGrant, operation: string, args: Record<string, unknown>) {
  const money = moneyArguments(rpcSchemas[operation as RpcName]);
  if (args.id == null || (!money.own.length && !money.inner)) return; // adding, or nothing hidden to lose
  const getterFn = rpcEntry(operation)?.entry.getter;
  const getter = `${operation.split(".")[0]}.${getterFn}`;
  if (money.inner || !getterFn) {
    throw refuse(`Changing a record with ${operation} needs the grant to allow seeing prices: the record's prices would be lost.`);
  }
  // A record the agent names itself and that is not there yet (404) is being added; any other failure stops the edit.
  const stored = (await service.dispatch(getter, { id: args.id }, grant.changeSource).catch((error) => {
    if (isRpcError(error) && error.status === 404) return null;
    throw error;
  })) as Record<string, unknown> | null;
  for (const name of money.own) {
    const kept = stored?.[name] ?? stored?.[toSnakeCase(name)];
    if (kept != null) args[name] = kept;
  }
}

/**
 * Makes a record an agent read fit the operation that saves it, so it can be sent back as it is.
 * A read names a linked record `customerPublicId` where the save takes `customerId`, gives its
 * `version` where a change takes `expectedVersion`, and gives an empty field as null where most
 * saves take an empty field only as left out: the link and the version are carried over, and the
 * nulls the save's arguments refuse are left out.
 */
function asSaved(operation: string, args: Record<string, unknown>) {
  const schema = rpcSchemas[operation as RpcName];
  if (args.id != null && args.expectedVersion == null && typeof args.version === "number") args.expectedVersion = args.version;
  const described = describeArguments(schema);
  for (const name of described && typeof described === "object" ? Object.keys(described) : []) {
    const link = name.replace(/\?$/, "");
    const read = args[link.replace(/Id$/, "PublicId")];
    if (link.endsWith("Id") && args[link] == null && read != null) args[link] = read;
  }
  const parsed = schema.safeParse(args);
  if (parsed.success) return;
  for (const { path } of parsed.error.issues) {
    let holder: unknown = args;
    for (const key of path.slice(0, -1)) holder = (holder as Record<string | number, unknown> | null)?.[key];
    const last = path.at(-1);
    if (holder && !Array.isArray(holder) && typeof last === "string" && (holder as Record<string, unknown>)[last] === null) {
      delete (holder as Record<string, unknown>)[last];
    }
  }
}

/**
 * A tool that lists the window's list RPC's rows for a search, through an
 * allow-list projection (`read`), so no price leaves it: at most `limit` of
 * them (default DEFAULT_ROWS, never over AGENT_ROW_CAP), cut by capRows, with
 * `truncated` saying whether more matched.
 */
function listTool(def: {
  name: string;
  description: string;
  query: string;
  rpc: RpcName;
  read: (dispatch: (name: RpcName, args?: Record<string, unknown>) => Promise<any>, query: string) => Promise<Record<string, unknown>[]>;
}): AgentToolDef {
  return {
    name: def.name,
    description: `${def.description} \`truncated\` is true when more items match than were returned.`,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: QUERY_MAX, description: def.query },
        limit: { type: "integer", minimum: 1, description: `Most items to return (default ${DEFAULT_ROWS}, at most ${AGENT_ROW_CAP}).` },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    rpc: def.rpc,
    run: async (service, grant, input) => {
      allowed(grant, def.rpc, "read");
      const limit = Math.min(Number(input.limit ?? DEFAULT_ROWS), AGENT_ROW_CAP);
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RpcError({ status: 400, code: "VALIDATION_ERROR", message: "limit must be a whole number of at least 1." });
      }
      const query = String(input.query ?? "");
      if (query.length > QUERY_MAX) {
        throw new RpcError({ status: 400, code: "VALIDATION_ERROR", message: `query must be at most ${QUERY_MAX} characters.` });
      }
      const rows = await def.read((name, args = {}) => service.dispatch(name, args, grant.changeSource), query);
      // One row more than asked for tells whether there were more.
      const { value, truncated } = capRows(rows.slice(0, limit + 1), limit);
      return { items: value, truncated };
    },
  };
}

/** read_records and change_records: one operation from list_operations, of their kind. */
async function runOperation(service: AgentDispatch, grant: AgentGrant, input: Record<string, unknown>, kind: "read" | "change") {
  const operation = String(input.operation ?? "");
  allowed(grant, operation, kind);
  // A copy in the form the bridge sends: asSaved changes it, and JSON holds no undefined.
  const args = JSON.parse(JSON.stringify(input.arguments ?? {})) as Record<string, unknown>;
  if (!grant.canSeePrices) {
    const field = moneyFieldIn(args);
    if (field) throw refuse(`This agent's grant does not allow seeing or setting prices, and ${field} is one. Leave it out.`);
    if (kind === "change") await keepHiddenFields(service, grant, operation, args);
  }
  if (kind === "change") {
    asSaved(operation, args);
    // The service's own fields: a fresh id a call, so an agent's repeat is a new change.
    args.clientMutationId = randomUUID();
  }
  const result = await service.dispatch(operation, args, grant.changeSource);
  if (kind === "change") await service.noteAgentChange(grant.grantId);
  const { value, truncated } = capRows(grant.canSeePrices ? result : withoutMoney(result), AGENT_ROW_CAP);
  return { result: value, truncated };
}

export const AGENT_TOOLS: AgentToolDef[] = [
  listTool({
    name: "search_catalog",
    description:
      "Search the business's catalog of products, services and bundles by name or classification. " +
      "Returns each item's id, name, type, unit, classification and whether it is active. Prices are not included.",
    query: "Words to look for. Leave empty to list items.",
    rpc: "catalog.listCatalogItems",
    // The catalog list comes active first, then by name.
    read: async (dispatch, query) => {
      const key = searchKey(query);
      const items: RpcResult<"catalog.listCatalogItems"> = await dispatch("catalog.listCatalogItems");
      return items
        .filter((item) => !key || searchKey([item.customName, item.templateName, item.categoryLabel, item.categoryCode].join(" ")).includes(key))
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
    description:
      "List stock levels: each inventory item's id, SKU, name and unit, its location and the quantity on hand, " +
      "by name and then location. Cost and selling prices are not included.",
    query: "Words in the item's name, SKU or barcode. Leave empty to list items.",
    rpc: "inventory.listInventoryItems",
    read: async (dispatch, query) => {
      const [items, places]: [RpcResult<"inventory.listInventoryItems">, RpcResult<"locations.listLocations">] = await Promise.all([
        dispatch("inventory.listInventoryItems", { q: query }),
        dispatch("locations.listLocations"),
      ]);
      const placeName = new Map(places.map((place) => [place.id, place.name]));
      return items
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
    description:
      "List what this agent's grant allows in the business file: each operation's name, its area, whether it reads or changes records, " +
      "and its arguments (a name ending in ? may be left out). Call it before read_records or change_records. " +
      "The person who runs kleaf decides the grant's areas and whether it may read, add and change records, and see prices.",
    input_schema: {
      type: "object",
      properties: { area: { type: "string", enum: [...AGENT_AREAS], description: "Only this area's operations." } },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: async (_service, grant, input) => {
      const operations = [...RPC_NAMES]
        .sort()
        .flatMap((operation) => {
          const policy = operationPolicy(operation);
          if (!policy || refusal(grant, policy) || (input.area && policy.area !== input.area)) return [];
          return [{ operation, area: policy.area, kind: policy.kind, arguments: describeArguments(rpcSchemas[operation], 0, grant.canSeePrices) }];
        });
      return { operations, seesPrices: grant.canSeePrices };
    },
  },
  {
    name: "read_records",
    description:
      "Run one reading operation from list_operations and return its records. Lists are cut to " +
      `${AGENT_ROW_CAP} rows; \`truncated\` is true when one was. Money fields are left out unless the grant allows seeing prices.`,
    input_schema: OPERATION_INPUT,
    annotations: READ_ONLY,
    run: (service, grant, input) => runOperation(service, grant, input, "read"),
  },
  {
    name: "change_records",
    description:
      "Run one operation from list_operations that adds or changes a record. The change applies at once, shows in kleaf's History " +
      "under this agent's name, and the person can reverse it there. Nothing can be deleted. To change a record, read it first and " +
      "send the whole record back with the changes made: most operations replace the record, so a field left out is cleared. " +
      "The record's version goes back with it; an operation that changes a record by its id alone (a status change) takes that " +
      "version as expectedVersion. A version that is not the record's current one is refused as a conflict that gives the current one.",
    input_schema: OPERATION_INPUT,
    annotations: CHANGES,
    run: (service, grant, input) => runOperation(service, grant, input, "change"),
  },
];

/**
 * Runs one tool call for an agent: the grant's token and switches are checked
 * on every call, so a revoked, paused or narrowed grant, or another business
 * file, refuses the next one. It returns at most AGENT_ROW_CAP rows a list,
 * and says whether more matched.
 */
export async function runAgentTool(
  service: AgentDispatch,
  call: { token: string; tool: string; input: Record<string, unknown>; clientLabel?: string | null },
): Promise<Record<string, unknown>> {
  const tool = AGENT_TOOLS.find((def) => def.name === call.tool);
  if (!tool) throw new RpcError({ status: 404, code: "TOOL_NOT_FOUND", message: `Unknown tool: ${call.tool}` });
  const grant = await service.authorizeAgent(call.token, call.clientLabel);
  return tool.run(service, grant, call.input ?? {});
}
