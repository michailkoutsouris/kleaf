// The dev HTTP adapter: serves the local service in the RPC client's existing
// shape (`POST /api/rpc/<module>.<function>`, JSON in and out) so the SPA's
// dev server can proxy /api to it. Every call runs as the fixed local owner,
// like any other surface. Bind it to localhost only: there is no sign-in.
import { createServer } from "node:http";

import { isRpcError } from "../lib/rpc-error";
import type { ChangeSource } from "../routes/types";
import type { LocalService } from "./service";

const RPC_PATH = /^\/api\/rpc\/([\w.]+)$/;

export function createHttpAdapter(service: LocalService, changeSource: ChangeSource = "desktop") {
  return createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    };
    const name = request.method === "POST" ? RPC_PATH.exec(request.url ?? "")?.[1] : undefined;
    if (!name) return send(404, { status: 404, code: "NOT_FOUND", message: "Not found" });

    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    let args: unknown = {};
    try {
      args = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      return send(400, { status: 400, code: "VALIDATION_ERROR", message: "The request body is not JSON." });
    }
    try {
      send(200, await service.dispatch(name, args, changeSource));
    } catch (error) {
      if (isRpcError(error)) return send(error.status, error.toJSON());
      console.error(`[http adapter] ${name} failed:`, error);
      send(500, { status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." });
    }
  });
}
