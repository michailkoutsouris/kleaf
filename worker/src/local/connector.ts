// The local connector: the app's end of the MCP bridge (spec stories 125-135,
// docs/adr/0005-mcp-bridge-native-relay.md). Off by default; while on, the app
// listens on one Unix socket, agent.sock, in a 0700 folder of this OS user
// (never an abstract socket, never a TCP port) and checks every connecting
// peer's OS user with a native addon. The bridge, lmk-mcp, opens a connection
// with the agent grant's token and relays the agent's MCP messages, which the
// official MCP TypeScript SDK v2 serves here in both protocol eras. Every tool
// call runs through the local service's dispatch with the grant's change
// source (agent-tools.ts), so a revoke, a lock or another business file
// answers the next call.
import { McpServer, fromJsonSchema, type JsonSchemaType, type ServerContext } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { chmod, lstat, mkdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { isRpcError, RpcError } from "../lib/rpc-error";
import { AGENT_TOOLS, LOCKED_MESSAGE, MCP_SERVER_INFO, runAgentTool } from "./agent-tools";
import type { LocalService } from "./service";

export const CONNECTOR_SOCKET = "agent.sock";

/** The connector's folder: <home>/.lm-korvin, as the bridge computes it (LMK_CONNECTOR_DIR overrides both). */
export const connectorDir = (env: NodeJS.ProcessEnv = process.env) =>
  env.LMK_CONNECTOR_DIR || join(userInfo().homedir, ".lm-korvin");

/** The peer check's native addon, built by native/build.ts into `nativeDir`. */
export function nativePeerUid(nativeDir: string): (fd: number) => number {
  const addon = { exports: {} as { peerUid: (fd: number) => number } };
  process.dlopen(addon, join(nativeDir, "peer-user.node"));
  return addon.exports.peerUid;
}

const MAX_HELLO = 1024;
const OTHER_USER = "LM Korvin refused this connection: it comes from another user account on this computer.";

/** What an agent is told when a call fails: the locked error, a refusal or a validation message. */
function agentError(error: unknown) {
  if (isRpcError(error) && error.code === "LOCKED") return LOCKED_MESSAGE;
  if (isRpcError(error) && error.status < 500) return error.message;
  console.error("[connector] an agent's call failed:", error);
  return "Something went wrong in LM Korvin. Please try again.";
}

/** The client an agent reports about itself: a display label, never its identity. */
function clientLabel(mcp: McpServer, ctx: ServerContext) {
  const info = (ctx.mcpReq.envelope?.["io.modelcontextprotocol/clientInfo" as never] ?? mcp.server.getClientVersion()) as
    | { name?: string; version?: string }
    | undefined;
  return info?.name ? `${info.name} ${info.version ?? ""}`.trim() : null;
}

/** One MCP server per bridge connection, serving the grant's tools over dispatch. */
function agentServer(service: LocalService, token: string) {
  const mcp = new McpServer(MCP_SERVER_INFO, { capabilities: { tools: {} } });
  for (const tool of AGENT_TOOLS) {
    mcp.registerTool(
      tool.name,
      { description: tool.description, inputSchema: fromJsonSchema<Record<string, unknown>>(tool.input_schema as JsonSchemaType), annotations: tool.annotations },
      async (input: Record<string, unknown>, ctx: ServerContext) => {
        try {
          const result = await runAgentTool(service, { token, tool: tool.name, input, clientLabel: clientLabel(mcp, ctx) });
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text" as const, text: agentError(error) }] };
        }
      },
    );
  }
  return mcp;
}

/**
 * `peerUid` reads a connected socket's peer user (nativePeerUid); `dir` is the
 * connector's folder (connectorDir()).
 */
export function createConnector(
  service: LocalService,
  options: { peerUid: (fd: number) => number; dir?: string },
) {
  const dir = options.dir ?? connectorDir();
  const path = join(dir, CONNECTOR_SOCKET);
  const connections = new Set<Socket>();
  let server: Server | null = null;

  function accept(socket: Socket) {
    connections.add(socket);
    socket.on("close", () => connections.delete(socket));
    socket.on("error", () => socket.destroy());
    let peer: number | null = null;
    try {
      peer = options.peerUid((socket as unknown as { _handle: { fd: number } })._handle.fd);
    } catch (error) {
      console.error("[connector] a connecting peer's user could not be read:", error);
    }
    if (peer !== process.getuid!()) return void socket.end(`${JSON.stringify({ refused: OTHER_USER })}\n`);

    // The first line is the bridge's {"token"}; everything after it is MCP.
    const input = new PassThrough();
    let hello: Buffer | null = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      if (!hello) return void input.write(chunk);
      hello = Buffer.concat([hello, chunk]);
      const end = hello.indexOf(10);
      if (end < 0) return void (hello.length > MAX_HELLO && socket.destroy());
      let token = "";
      try {
        token = String(JSON.parse(hello.subarray(0, end).toString("utf8")).token ?? "");
      } catch {
        return void socket.destroy();
      }
      const rest = hello.subarray(end + 1);
      hello = null;
      socket.write(`${JSON.stringify({ ready: true })}\n`);
      const handle = serveStdio(() => agentServer(service, token), { transport: new StdioServerTransport(input, socket) });
      socket.on("close", () => void handle.close());
      if (rest.length) input.write(rest);
    });
    socket.on("end", () => input.end());
  }

  return {
    /** Starts listening; refused on Windows until its named pipe and peer checks land (#60). */
    async start() {
      if (process.platform === "win32") {
        throw new RpcError({
          status: 501,
          code: "CONNECTOR_UNSUPPORTED",
          message: "The local connector is not available on Windows yet.",
        });
      }
      if (server) return;
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const folder = await lstat(dir);
      if (!folder.isDirectory() || folder.uid !== process.getuid!()) {
        throw new RpcError({
          status: 409,
          code: "CONNECTOR_FOLDER_UNSAFE",
          message: `The local connector's folder (${dir}) must be a folder of this user account.`,
        });
      }
      if ((folder.mode & 0o777) !== 0o700) await chmod(dir, 0o700);
      await rm(path, { force: true }); // left by an app that did not stop it
      const listening = createServer(accept);
      await new Promise<void>((resolve, reject) => {
        listening.once("error", reject);
        listening.listen({ path, readableAll: false, writableAll: false }, resolve);
      });
      await chmod(path, 0o600);
      server = listening;
    },

    /** Stops listening and ends every bridge's connection. */
    async stop() {
      const closing = server;
      server = null;
      if (!closing) return;
      for (const socket of connections) socket.destroy();
      await new Promise((resolve) => closing.close(resolve));
      await rm(path, { force: true });
    },

    /** The socket path while listening, else null. */
    address: () => (server ? (server.address() as string) : null),
  };
}

export type Connector = ReturnType<typeof createConnector>;
