// The local connector: the app's end of the MCP bridge (spec stories 125-135,
// docs/adr/0005-mcp-bridge-native-relay.md). Off by default; while on, the app
// listens on one channel only this OS user can open, never a TCP port, and its
// native code checks every connecting peer's OS user. On macOS and Linux that
// is a Unix socket, agent.sock, in a 0700 folder (never an abstract socket) and
// a native addon. On Windows it is a named pipe that only this logon session
// may open and no network client can reach, owned by a small native program
// the app starts (native/agent-pipe.c): Node can set neither. The bridge,
// kleaf-mcp, opens a connection with the agent grant's token and relays the
// agent's MCP messages, which the official MCP TypeScript SDK v2 serves here
// in both protocol eras. Every tool call runs through the local service's
// dispatch with the grant's change source (agent-tools.ts), so a revoke, a
// lock or another business file answers the next call.
import { McpServer, fromJsonSchema, type JsonSchemaType, type ServerContext } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { Duplex, PassThrough } from "node:stream";

import { RpcError } from "../lib/rpc-error";
import { serialQueue } from "../lib/serial-queue";
import { agentFailure, failureText, OTHER_USER_FAILURE } from "./agent-errors";
import { AGENT_INSTRUCTIONS, AGENT_PROMPTS, MCP_SERVER_INFO } from "./agent-guide";
import { AGENT_TOOLS, runAgentTool } from "./agent-tools";
import type { LocalService } from "./service";
import { CONNECTOR, peerCheckFile } from "../../../desktop/layout.mjs";
import { CONNECTOR_ENV } from "../../../src/shared/connector";

/** The connector's folder: <home>/.kleaf, as the bridge computes it (KLEAF_CONNECTOR_DIR overrides both). */
const connectorDir = (env: NodeJS.ProcessEnv = process.env) =>
  env[CONNECTOR_ENV.dir] || join(userInfo().homedir, CONNECTOR.folder);

/** The peer check's native addon, built by native/build.ts into `nativeDir` and loaded at the first connection. */
export function nativePeerUid(nativeDir: string): (fd: number) => number {
  let peerUid: ((fd: number) => number) | undefined;
  return (fd) => {
    if (!peerUid) {
      const addon = { exports: {} as { peerUid: (fd: number) => number } };
      process.dlopen(addon, join(nativeDir, peerCheckFile(process.platform)));
      peerUid = addon.exports.peerUid;
    }
    return peerUid(fd);
  };
}

/** The connector's native part on this OS, from the folder native/build.ts builds into. */
export const nativeParts = (nativeDir: string) =>
  process.platform === "win32" ? { pipeServer: join(nativeDir, peerCheckFile("win32")) } : { peerUid: nativePeerUid(nativeDir) };

const MAX_HELLO = 1024;
const READY_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 2_000;
const pipeRefused = (why: string) =>
  new RpcError({
    status: 409,
    code: "CONNECTOR_PIPE_REFUSED",
    message: "kleaf could not open a private connection for agents on this computer, so the local connector stays off. {{reason}}",
    params: { reason: why },
  });

interface Listening {
  address: string;
  close(): Promise<void>;
}

/**
 * Windows: starts the pipe server and hands `serve` each client it admits. The
 * program makes the pipe for this logon session only, refuses network clients
 * and checks each client's user; here its lines become one stream per client.
 * Rejects when the pipe can't be made that way: nothing else is listened on.
 */
function listenOnPipe(exe: string, dir: string | undefined, serve: (stream: Duplex) => void, gone: () => void) {
  return new Promise<Listening>((resolve, reject) => {
    const child = spawn(exe, [], { env: dir ? { ...process.env, [CONNECTOR_ENV.dir]: dir } : process.env, windowsHide: true });
    const clients = new Map<string, Duplex>();
    const exited = new Promise<void>((done) => child.once("close", () => done()));
    let address = "";
    let said = "";
    const refuse = (why: string) => {
      clearTimeout(waiting);
      child.kill();
      reject(pipeRefused(why));
    };
    const waiting = setTimeout(() => refuse("Its pipe program did not start."), READY_TIMEOUT_MS);
    child.stdin.on("error", () => undefined); // written to after it left
    child.stderr.setEncoding("utf8").on("data", (text: string) => (said += text));
    child.once("error", (error) => refuse(error.message));
    child.once("close", () => {
      for (const stream of clients.values()) stream.destroy();
      if (address) {
        // It said why if it stopped by itself (the pipe could not be kept); turned off, it says nothing.
        if (said.trim()) console.error("[connector] the pipe program stopped:", said.trim());
        return gone();
      }
      console.error("[connector] the pipe program refused to listen:", said.trim());
      refuse(said.trim());
    });

    const line = (data: Buffer) => {
      if (!address) {
        const text = data.toString("utf8");
        if (!text.startsWith("ready ")) return;
        address = text.slice(6);
        clearTimeout(waiting);
        return resolve({
          address,
          close: async () => {
            child.stdin.end(); // it exits, which closes every client's pipe
            // Stopped by force if it has not left in time, so that turning the connector off never hangs.
            const forced = setTimeout(() => child.kill(), STOP_TIMEOUT_MS);
            await exited;
            clearTimeout(forced);
          },
        });
      }
      const at = data.findIndex((byte) => byte < 48 || byte > 57);
      const id = data.subarray(0, at).toString();
      const op = String.fromCharCode(data[at]!);
      if (op === ":") return void clients.get(id)?.push(Buffer.concat([data.subarray(at + 1), NEWLINE]));
      if (op === "-") return void clients.get(id)?.destroy();
      if (op !== "+") return;
      let unsent = Buffer.alloc(0);
      const stream = new Duplex({
        read() {},
        // The program passes whole lines, as MCP's messages are.
        write(chunk: Buffer, _encoding, done) {
          unsent = Buffer.concat([unsent, chunk]);
          for (let end; (end = unsent.indexOf(10)) >= 0; unsent = unsent.subarray(end + 1)) {
            child.stdin.write(Buffer.concat([Buffer.from(`${id}:`), unsent.subarray(0, end + 1)]));
          }
          done();
        },
        destroy(error, done) {
          if (clients.delete(id)) child.stdin.write(`${id}-\n`);
          done(error);
        },
      });
      clients.set(id, stream);
      serve(stream);
    };
    let rest = Buffer.alloc(0);
    child.stdout.on("data", (chunk: Buffer) => {
      rest = Buffer.concat([rest, chunk]);
      for (let end; (end = rest.indexOf(10)) >= 0; rest = rest.subarray(end + 1)) line(rest.subarray(0, end));
    });
  });
}
const NEWLINE = Buffer.from("\n");

/** An input schema as MCP lists it. The SDK lets any object through: the tool checks it, so a refusal has the one shape (agent-errors.ts). */
const listed = (schema: unknown) => {
  const { "~standard": standard } = fromJsonSchema<Record<string, any>>(schema as JsonSchemaType);
  return { "~standard": { ...standard, validate: (value: unknown) => ({ value: value as Record<string, any> }) } };
};

/** What a call was about, for the words of its failure. */
const calledFor = (tool: string, { operation, id, arguments: given }: Record<string, any>) => ({
  tool,
  operation: typeof operation === "string" ? operation : undefined,
  id: [id, given?.id].find((one) => typeof one === "string"),
});

/** The client an agent reports about itself: a display label, never its identity. */
function clientLabel(mcp: McpServer, ctx: ServerContext) {
  const info = (ctx.mcpReq.envelope?.["io.modelcontextprotocol/clientInfo" as never] ?? mcp.server.getClientVersion()) as
    | { name?: string; version?: string }
    | undefined;
  return info?.name ? `${info.name} ${info.version ?? ""}`.trim() : null;
}

/** One MCP server per bridge connection, serving the grant's tools over dispatch, and the prompts. */
function agentServer(service: LocalService, token: string) {
  const mcp = new McpServer(MCP_SERVER_INFO, { capabilities: { tools: {}, prompts: {} }, instructions: AGENT_INSTRUCTIONS });
  for (const { name, title, description, arguments: takes, text } of AGENT_PROMPTS) {
    const asked = (given: Record<string, string | undefined>) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: text(given) } }] });
    if (!takes.length) {
      mcp.registerPrompt(name, { title, description }, () => asked({}));
      continue;
    }
    const properties = Object.fromEntries(takes.map((one) => [one.name, { type: "string", description: one.description }]));
    const required = takes.filter((one) => one.required).map((one) => one.name);
    mcp.registerPrompt(name, { title, description, argsSchema: listed({ type: "object", properties, required }) }, asked);
  }
  for (const tool of AGENT_TOOLS) {
    mcp.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: listed(tool.input_schema), annotations: tool.annotations },
      async (input: Record<string, unknown>, ctx: ServerContext) => {
        try {
          const result = await runAgentTool(service, { token, tool: tool.name, input, clientLabel: clientLabel(mcp, ctx) });
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text" as const, text: failureText(agentFailure(error, calledFor(tool.name, input ?? {}))) }] };
        }
      },
    );
  }
  return mcp;
}

/**
 * `peerUid` reads a connected socket's peer user on macOS and Linux
 * (nativePeerUid); `pipeServer` is the pipe program on Windows; nativeParts()
 * gives the one this OS needs. `dir` is the connector's folder (connectorDir()),
 * which on Windows only names the pipe.
 */
export function createConnector(
  service: LocalService,
  options: { peerUid?: (fd: number) => number; pipeServer?: string; dir?: string },
) {
  const connections = new Set<Duplex>();
  let listening: Listening | null = null;

  /** A connection whose peer is this OS user: the first line is the bridge's {"token"}, everything after it is MCP. */
  function serve(stream: Duplex) {
    connections.add(stream);
    const input = new PassThrough();
    stream.on("close", () => {
      connections.delete(stream);
      input.end();
    });
    stream.on("error", () => stream.destroy());
    let hello: Buffer | null = Buffer.alloc(0);
    stream.on("data", (chunk: Buffer) => {
      if (!hello) return void input.write(chunk);
      hello = Buffer.concat([hello, chunk]);
      const end = hello.indexOf(10);
      if (end < 0) return void (hello.length > MAX_HELLO && stream.destroy());
      let token = "";
      try {
        token = String(JSON.parse(hello.subarray(0, end).toString("utf8")).token ?? "");
      } catch {
        return void stream.destroy();
      }
      const rest = hello.subarray(end + 1);
      hello = null;
      stream.write(`${JSON.stringify({ ready: true })}\n`);
      stream.on("close", service.agentConnected(token));
      const handle = serveStdio(() => agentServer(service, token), { transport: new StdioServerTransport(input, stream) });
      stream.on("close", () => void handle.close());
      if (rest.length) input.write(rest);
    });
    stream.on("end", () => input.end());
  }

  /** macOS and Linux: the peer's user is checked before anything is read from it. */
  function accept(socket: Socket) {
    let peer: number | null = null;
    try {
      peer = options.peerUid!((socket as unknown as { _handle: { fd: number } })._handle.fd);
    } catch (error) {
      console.error("[connector] a connecting peer's user could not be read:", error);
    }
    if (peer === process.getuid!()) return serve(socket);
    // Told why, with nothing read from it; kept until it closes so that stop() ends it too.
    connections.add(socket);
    socket.on("close", () => connections.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.end(`${JSON.stringify({ refused: failureText(OTHER_USER_FAILURE) })}\n`);
  }

  async function listenOnSocket(): Promise<Listening> {
    const dir = options.dir ?? connectorDir();
    const path = join(dir, CONNECTOR.socket);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const folder = await lstat(dir);
    if (!folder.isDirectory() || folder.uid !== process.getuid!()) {
      throw new RpcError({
        status: 409,
        code: "CONNECTOR_FOLDER_UNSAFE",
        message: "The local connector's folder ({{folder}}) must be a folder of this user account.",
        params: { folder: dir },
      });
    }
    if ((folder.mode & 0o777) !== 0o700) await chmod(dir, 0o700);
    await rm(path, { force: true }); // left by an app that did not stop it
    const server = createServer(accept);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ path, readableAll: false, writableAll: false }, resolve);
    });
    await chmod(path, 0o600);
    return {
      address: path,
      close: async () => {
        await new Promise((resolve) => server.close(resolve));
        await rm(path, { force: true });
      },
    };
  }

  // One start or stop at a time: a stop asked for while a start still waits for its pipe comes after it.
  const inTurn = serialQueue();

  return {
    /** Starts listening. Refuses when the channel can't be kept to this OS user: there is no other one. */
    start: () =>
      inTurn(async () => {
        if (listening) return;
        if (process.platform !== "win32") return void (listening = await listenOnSocket());
        if (!options.pipeServer) throw pipeRefused("Its pipe program is missing.");
        const pipe = await listenOnPipe(options.pipeServer, options.dir, serve, () => {
          // The pipe program stopped by itself: its clients went with it.
          if (listening === pipe) listening = null;
        });
        listening = pipe;
      }),

    /** Stops listening and ends every bridge's connection. */
    stop: () =>
      inTurn(async () => {
        const closing = listening;
        listening = null;
        if (!closing) return;
        for (const stream of connections) stream.destroy();
        await closing.close();
      }),

    /** The socket's path or the pipe's name while listening, else null. */
    address: () => listening?.address ?? null,
  };
}

export type Connector = ReturnType<typeof createConnector>;
