// The tools an agent grant allows, in the shape of the old in-app assistant's
// tool registry (commit 1d4c6f5, worker/src/bro/tools.ts): each is a thin,
// declarative wrapper over one RPC. They run only through the local service's
// dispatch, with the grant's change source, so validation, the read/mutation
// classification and History attribution apply. No raw SQL, no file access.
// v1 grants are read-only and allow catalog search and a stock summary with no
// prices (spec story 131), at most AGENT_ROW_CAP rows a call (story 136).
import { RpcError } from "../lib/rpc-error";
import type { ChangeSource } from "../routes/types";

export interface AgentToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool's input, as MCP lists it. */
  input_schema: { type: "object"; properties: Record<string, unknown>; additionalProperties?: boolean };
  /** MCP tool annotations: hints for the agent's client, never a permission. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** The RPC this tool proxies to; dispatch refuses it unless it is registered. */
  rpc: string;
  /** Maps the agent's input, its `limit` already capped, to the RPC's arguments; dispatch validates them. */
  buildArgs: (input: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * What every agent call gets while LM Korvin is locked, closed or has its local
 * connector off. The bridge answers with it when it can't reach the app.
 */
export const LOCKED_MESSAGE =
  "LM Korvin is locked. Open LM Korvin and unlock the business file, with the local connector on in Settings > Agent access.";

/** What an agent's client is told about the server behind the bridge. */
export const MCP_SERVER_INFO = { name: "lm-korvin", version: "1.0.0" };

/** The most rows a tool returns in one call; a larger `limit` is clamped to it. */
export const AGENT_ROW_CAP = 50;
const DEFAULT_ROWS = 20;
/** How many tool calls each agent grant may make in any minute; the local service refuses the rest. */
export const AGENT_CALLS_PER_MINUTE = 60;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    name: "search_catalog",
    description:
      "Search the business's catalog of products, services and bundles by name or classification. " +
      "Returns each item's id, name, type, unit, classification and whether it is active. Prices are not included. " +
      "`truncated` is true when more items match than were returned.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200, description: "Words to look for. Leave empty to list items." },
        limit: { type: "integer", minimum: 1, description: `Most items to return (default ${DEFAULT_ROWS}, at most ${AGENT_ROW_CAP}).` },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    rpc: "catalog.searchCatalog",
    buildArgs: (input) => ({ query: input.query ?? "", limit: input.limit }),
  },
  {
    name: "stock_summary",
    description:
      "List stock levels: each inventory item's id, SKU, name and unit, its location and the quantity on hand, " +
      "by name and then location. Cost and selling prices are not included. " +
      "`truncated` is true when more items match than were returned.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200, description: "Words in the item's name, SKU or barcode. Leave empty to list items." },
        limit: { type: "integer", minimum: 1, description: `Most items to return (default ${DEFAULT_ROWS}, at most ${AGENT_ROW_CAP}).` },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    rpc: "inventory.listStockLevels",
    buildArgs: (input) => ({ query: input.query ?? "", limit: input.limit }),
  },
];

type AgentDispatch = {
  authorizeAgent(token: string, clientLabel?: string | null): Promise<{ changeSource: ChangeSource }>;
  dispatch(name: string, args: unknown, changeSource: ChangeSource): Promise<unknown>;
};

/**
 * Runs one tool call for an agent: the grant's token is checked on every call,
 * so a revoked grant or another business file refuses the next one. It returns
 * at most AGENT_ROW_CAP rows, and says whether more matched.
 */
export async function runAgentTool(
  service: AgentDispatch,
  call: { token: string; tool: string; input: Record<string, unknown>; clientLabel?: string | null },
): Promise<{ items: unknown[]; truncated: boolean }> {
  const tool = AGENT_TOOLS.find((def) => def.name === call.tool);
  if (!tool) throw new RpcError({ status: 404, code: "TOOL_NOT_FOUND", message: `Unknown tool: ${call.tool}` });
  const { changeSource } = await service.authorizeAgent(call.token, call.clientLabel);
  const input = call.input ?? {};
  const limit = Math.min(Number(input.limit ?? DEFAULT_ROWS), AGENT_ROW_CAP);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RpcError({ status: 400, code: "VALIDATION_ERROR", message: "limit must be a whole number of at least 1." });
  }
  // One row more than asked for tells whether there were more.
  const rows = (await service.dispatch(tool.rpc, tool.buildArgs({ ...input, limit: limit + 1 }), changeSource)) as unknown[];
  return { items: rows.slice(0, limit), truncated: rows.length > limit };
}
