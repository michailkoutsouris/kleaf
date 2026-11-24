// The dev HTTP adapter: serves the local service in the RPC client's existing
// shape (`POST /api/rpc/<module>.<function>`, JSON in and out) so the SPA's
// dev server can proxy /api to it. Every call runs as the fixed local owner,
// like any other surface. Bind it to localhost only: there is no sign-in.
import { createServer } from "node:http";

import { isRpcError } from "../lib/rpc-error";
import type { ChangeSource } from "../routes/types";
import type { LocalService } from "./service";

const RPC_PATH = /^\/api\/rpc\/([\w.]+)$/;

export type ApiResponse = { status: number; body: unknown };

/**
 * The one route every UI adapter serves: `POST /api/rpc/<name>` with a JSON
 * body, answered with the dispatch result or the RpcError's JSON. The dev HTTP
 * server and the desktop app protocol both go through here.
 */
export async function handleApiRequest(
  service: LocalService,
  request: { method: string; path: string; body: string },
  changeSource: ChangeSource = "desktop",
): Promise<ApiResponse> {
  const name = request.method === "POST" ? RPC_PATH.exec(request.path)?.[1] : undefined;
  if (!name) return { status: 404, body: { status: 404, code: "NOT_FOUND", message: "Not found" } };

  let args: unknown;
  try {
    args = JSON.parse(request.body || "{}");
  } catch {
    return { status: 400, body: { status: 400, code: "VALIDATION_ERROR", message: "The request body is not JSON." } };
  }
  try {
    return { status: 200, body: await service.dispatch(name, args, changeSource) };
  } catch (error) {
    if (isRpcError(error)) return { status: error.status, body: error.toJSON() };
    console.error(`[api] ${name} failed:`, error);
    return {
      status: 500,
      body: { status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." },
    };
  }
}

export function createHttpAdapter(service: LocalService, changeSource: ChangeSource = "desktop") {
  return createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const { status, body } = await handleApiRequest(
      service,
      { method: request.method ?? "GET", path: request.url ?? "", body: Buffer.concat(chunks).toString("utf8") },
      changeSource,
    );
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  });
}
