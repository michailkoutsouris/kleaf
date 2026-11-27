// The dev HTTP adapter: serves the local service in the RPC client's existing
// shape (`POST /api/rpc/<module>.<function>`, JSON in and out) so the SPA's
// dev server can proxy /api to it. Every call runs as the fixed local owner,
// like any other surface. It is development tooling, not the deferred browser
// view: there is no sign-in or pairing, so it binds to localhost, answers only
// requests a web page elsewhere can't forge (a JSON body, a loopback Host), and
// the dev server serves only business files whose passphrase is public
// (dev-unlock.ts), so no real records are ever behind it.
import { createServer } from "node:http";

import { isRpcError } from "../lib/rpc-error";
import type { ChangeSource } from "../routes/types";
import type { LocalService } from "./service";

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

const RPC_PATH = /^\/api\/rpc\/([\w.]+)$/;
const FILE_PATH = /^\/api\/files\/([\w-]+)$/;

/** JSON, or a stored file's bytes with its `contentType`. */
export type ApiResponse = { status: number; body: unknown; contentType?: string };

/**
 * The routes every UI adapter serves: `POST /api/rpc/<name>` with a JSON body,
 * answered with the dispatch result or the RpcError's JSON, and
 * `GET /api/files/<id>`, answered with a stored file's bytes (an `<img src>`
 * reads it). The dev HTTP server and the desktop app protocol both go through here.
 */
export async function handleApiRequest(
  service: LocalService,
  request: { method: string; path: string; body: string },
  changeSource: ChangeSource = "desktop",
): Promise<ApiResponse> {
  const fileId = request.method === "GET" ? FILE_PATH.exec(request.path)?.[1] : undefined;
  const name = request.method === "POST" ? RPC_PATH.exec(request.path)?.[1] : fileId && "files.getFile";
  if (!name) return { status: 404, body: { status: 404, code: "NOT_FOUND", message: "Not found" } };

  let args: unknown;
  try {
    args = fileId ? { id: fileId } : JSON.parse(request.body || "{}");
  } catch {
    return { status: 400, body: { status: 400, code: "VALIDATION_ERROR", message: "The request body is not JSON." } };
  }
  try {
    const result = await service.dispatch(name, args, changeSource);
    if (!fileId) return { status: 200, body: result };
    const file = result as { mimeType: string; data: string };
    return { status: 200, body: Buffer.from(file.data, "base64"), contentType: file.mimeType };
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
    const refuse = (status: number, code: string, message: string) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ status, code, message }));
    };
    // A DNS-rebinding page reaches the port under its own host name.
    if (!LOOPBACK_HOST.test(request.headers.host ?? "")) return refuse(403, "FORBIDDEN", "Not a loopback host.");
    // A cross-site form or fetch without a preflight can't send a JSON body.
    const json = /^application\/json\b/i.test(request.headers["content-type"] ?? "");
    if (request.method === "POST" && RPC_PATH.test(request.url ?? "") && !json) {
      return refuse(415, "UNSUPPORTED_MEDIA_TYPE", "The request body must be JSON.");
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const { status, body, contentType } = await handleApiRequest(
      service,
      { method: request.method ?? "GET", path: request.url ?? "", body: Buffer.concat(chunks).toString("utf8") },
      changeSource,
    );
    // no-store: nothing from the records may land in a browser's disk cache.
    response.writeHead(status, { "Content-Type": contentType ?? "application/json", "Cache-Control": "no-store" });
    response.end(contentType ? (body as Buffer) : JSON.stringify(body));
  });
}
