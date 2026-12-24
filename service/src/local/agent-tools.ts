// The tools an agent grant allows, each a thin wrapper over the local service's dispatch with the
// grant's change source, so validation, the read/mutation classification and History attribution
// apply. No raw SQL, no file access. A grant's switches decide what its agent reaches
// (agent-policy.ts, #81), and every operation goes through the general tools; catalog search and
// the stock summary are list tools of their own (listTool). Every answer of rows is found, paged
// and kept short by agent-records.ts, with a note for whatever was left out, and every refusal
// leaves here as an RpcError that agent-errors.ts turns into what the agent is told. The tools
// that change records are in agent-changes.ts.
import { isRpcError, RpcError } from "../lib/rpc-error";
import type { RpcResult } from "../routes/registry";
import { AGENT_AREAS } from "../../../src/shared/agent-access";
import { SEARCH_FIELDS, searchKey } from "../../../src/shared/search";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import { agentSchema, badArguments, describeArguments, readInput, shapeOf, type ToolInput } from "./agent-arguments";
import { allowed, missingRecord, operationsOf, pricesOff, refuseUnknown, send, shownAnswer, type AgentDispatch, type AgentGrant, type Row } from "./agent-calls";
import { changeRecords, updateRecord } from "./agent-changes";
import { agentFailure, type AgentFailure } from "./agent-errors";
import { guideFor } from "./agent-guide";
import { OPERATION_WORDS, SEARCHABLE } from "./agent-operations";
import { isHidden, moneyFieldIn, operationPolicy, refusal, withoutMoney } from "./agent-policy";
import { AGENT_ROW_CAP, fieldsOf, isEmpty, matchesQuery, pageOf } from "./agent-records";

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

/** The most rows the service gives a read that has a `limit` of its own; read_records does the paging. */
function mostRows(operation: string): number | undefined {
  const limit = shapeOf(agentSchema(operation))?.limit as { _def?: any } | undefined;
  const checks = limit?._def?.innerType?._def?.checks as Array<{ kind: string; value: number }> | undefined;
  return checks?.find((check) => check.kind === "max")?.value;
}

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
  const shown = shownAnswer(grant, answer);
  const { result, notes, ...page } = pageOf(shown.result, { ...input, limit }, { max: most, one: byId, names: fieldsOf(grant.canSeePrices ? answer : withoutMoney(answer)) });
  notes.push(...shown.notes);
  return { ...page, ...(notes.length ? { notes } : {}), result };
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
    guide: guideFor(grant),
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
      "Search the business's catalog of products, services and bundles by name, classification or barcode. " +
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
      "a line without an id is added, and a line you do not send is removed. In a week of hours send only the days to change. The answer shows each field before and after. " +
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

/** One tool call: the grant's token, the tool and its input, and the client that names itself. */
interface AgentCall {
  token: string;
  tool: string;
  input: Record<string, unknown>;
  clientLabel?: string | null;
}

/**
 * Runs one tool call for an agent: the grant's token and switches are checked
 * on every call, so a revoked, paused or narrowed grant, or another business
 * file, refuses the next one.
 */
export async function runAgentTool(service: AgentDispatch, call: AgentCall, seen?: (grant: AgentGrant) => void): Promise<Record<string, unknown>> {
  const tool = AGENT_TOOLS.find((def) => def.name === call.tool);
  if (!tool) throw new RpcError({ status: 404, code: "TOOL_NOT_FOUND", message: `Unknown tool: ${call.tool}` });
  const { timeZone } = await service.businessNow();
  const grant = { ...(await service.authorizeAgent(call.token, call.clientLabel)), timeZone };
  seen?.(grant);
  return tool.run(service, grant, readInput(tool.input_schema, call.input ?? {}));
}

/** A tool call as the agent's client hears it: its result, or why it did not go through, in the words its grant can follow. */
export async function answerAgent(service: AgentDispatch, call: AgentCall): Promise<{ result: Record<string, unknown> } | { failure: AgentFailure }> {
  let canRead: boolean | undefined;
  try {
    return { result: await runAgentTool(service, call, (grant) => (canRead = grant.canRead)) };
  } catch (error) {
    const { operation, id, arguments: given } = (call.input ?? {}) as Record<string, any>;
    return {
      failure: agentFailure(error, {
        tool: call.tool,
        operation: typeof operation === "string" ? operation : undefined,
        id: [id, given?.id].find((one) => typeof one === "string"),
        canRead,
      }),
    };
  }
}
