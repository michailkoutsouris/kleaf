// Seam 2 on Windows (spec story 135): what the local connector's named pipe keeps
// out. The pipe program the app starts (native/agent-pipe.c) makes the pipe for
// this logon session only and refuses clients from the network, and it checks each
// client's user. That check can't be reached past the pipe's own security, so the
// tests also run agent-pipe-open.exe, the same program built with a pipe anyone
// may open (tests/local/native-setup.ts). CI names a second local account in
// KLEAF_SECOND_ACCOUNT, with its password; without one those tests are skipped.
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";

import { createConnector } from "../../src/local/connector";
import { failureText, LOCKED_FAILURE, OTHER_SESSION_FAILURE } from "../../src/local/agent-errors";
import { BRIDGE, nativeTarget } from "../../native/build";
import { CONNECTOR, peerCheckFile } from "../../../desktop/layout.mjs";
import { CONNECTOR_ENV } from "../../../src/shared/connector";
import { freshBusinessFile } from "./helpers";

const ACCOUNT = process.env.KLEAF_SECOND_ACCOUNT;
const SECOND_ACCOUNT = Boolean(ACCOUNT && process.env.KLEAF_SECOND_ACCOUNT_PASSWORD);

/** The pipe's name for a connector folder, as win-pipe.h writes it. */
const pipeFor = (dir: string) => `\\\\.\\pipe\\${CONNECTOR.pipePrefix}${dir.replace(/[\\/:]/g, "_")}`;

async function connectorFolder() {
  const parent = await mkdtemp(join(tmpdir(), "kleaf-"));
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  return join(parent, "connector");
}

/** The app with its connector on, served by the shipped pipe program or the tests' open one. */
async function listening(program = peerCheckFile("win32")) {
  const { service } = await freshBusinessFile();
  const dir = await connectorFolder();
  const connector = createConnector(service, { dir, pipeServer: join(nativeTarget(), program) });
  await connector.start();
  onTestFinished(() => connector.stop());
  return { connector, dir, pipe: connector.address()! };
}

/** "connected", or the error's code. */
const reach = (path: string) =>
  new Promise<string>((resolve) => {
    const socket = connect(path);
    socket.once("connect", () => {
      socket.destroy();
      resolve("connected");
    });
    socket.once("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });

/** The same pipe as a client on another computer names it: through the network redirector. */
const overNetwork = (pipe: string) => pipe.replace("\\\\.\\", "\\\\localhost\\");

/**
 * Opens the pipe as the bridge does, as this account or the second one, and says what happened.
 * Not a blocking call: the app that answers the pipe runs in this process.
 */
const open = async (pipe: string, who: "self" | "second account") =>
  (
    await promisify(execFile)(
      "powershell.exe",
      [...POWERSHELL, join(__dirname, "open-pipe-as-account.ps1"), "-Pipe", pipe.replace("\\\\.\\pipe\\", ""), ...(who === "self" ? ["-Self"] : [])],
      // Windows 11 arm64 takes up to 40 seconds to compile the script's C# the first time.
      { encoding: "utf8", timeout: 120_000 },
    )
  ).stdout.trim();

const POWERSHELL = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"];

/** The lines a child prints, one per call, kept until asked for. */
const linesOf = (child: ReturnType<typeof spawn>) => {
  const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]();
  return async () => ((await lines.next()).value as string | undefined) ?? "";
};

/**
 * Takes the connector's pipe name before the app does, as this account or the second one, with a
 * pipe anyone may open (or nobody). Resolves once it listens, to what the first client to connect sent it.
 */
async function squat(dir: string, who: "self" | "second account" | "self, closed to everyone") {
  const child = spawn(
    "powershell.exe",
    [...POWERSHELL, join(__dirname, "squat-pipe-as-account.ps1"), "-Pipe", pipeFor(dir).replace("\\\\.\\pipe\\", ""), ...{ self: ["-Self"], "second account": [], "self, closed to everyone": ["-Closed"] }[who]],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  onTestFinished(() => void child.kill());
  const line = linesOf(child);
  expect(await line()).toMatch(/ listening$/);
  return line;
}

/** One tool call through the shipped bridge, as an agent's client makes it: the error the agent is shown. */
async function bridgeCall(dir: string, token: string) {
  const child = spawn(join(nativeTarget(), BRIDGE), [], { env: { ...process.env, [CONNECTOR_ENV.dir]: dir, [CONNECTOR_ENV.grant]: token }, stdio: ["pipe", "pipe", "inherit"] });
  onTestFinished(() => void child.kill());
  const line = linesOf(child);
  const request = async (id: number, method: string, params: Record<string, unknown>) => {
    child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return JSON.parse(await line()).result;
  };
  await request(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pipe-test", version: "1.0.0" } });
  const result = await request(2, "tools/call", { name: "search_catalog", arguments: {} });
  return result.isError ? (result.content[0].text as string) : "no error";
}

describe.runIf(process.platform === "win32")("the local connector's named pipe", () => {
  it("is one pipe named after this user's connector, and stops when the connector does", async () => {
    const { connector, dir, pipe } = await listening();

    expect(pipe).toBe(pipeFor(dir));
    expect(await reach(pipe)).toBe("connected");
    await connector.stop();
    expect(connector.address()).toBeNull();
    expect(await reach(pipe)).toBe("ENOENT");
  });

  it.each([peerCheckFile("win32"), "agent-pipe-open.exe"])("refuses a client that comes over the network (%s)", async (program) => {
    // A pipe Node makes is reached that way, so the network path works on this computer.
    const control = createServer().listen(`\\\\.\\pipe\\kleaf-test-${crypto.randomUUID()}`);
    onTestFinished(() => void control.close());
    await once(control, "listening");
    expect(await reach(overNetwork(control.address() as string))).toBe("connected");

    const { pipe } = await listening(program);

    expect(await reach(overNetwork(pipe))).toMatch(/^E(PERM|ACCES)$/);
    expect(await reach(pipe)).toBe("connected");
  });

  it("refuses to start, and listens on nothing else, when it can't make the pipe its own", async () => {
    const { service } = await freshBusinessFile();
    const dir = await connectorFolder();
    // Another program already holds the name.
    const squatter = createServer().listen(pipeFor(dir));
    onTestFinished(() => void squatter.close());
    await once(squatter, "listening");
    const connector = createConnector(service, { dir, pipeServer: join(nativeTarget(), peerCheckFile("win32")) });

    await expect(connector.start()).rejects.toMatchObject({
      code: "CONNECTOR_PIPE_REFUSED",
      message: expect.stringMatching(/^kleaf could not open a private connection for agents on this computer, so the local connector stays off\. .*could not be created/),
    });
    expect(connector.address()).toBeNull();
  });

  it("tells the agent when the pipe is there and closed to it, as kleaf's is from another sign-in of the same account", async () => {
    const dir = await connectorFolder();
    await squat(dir, "self, closed to everyone");

    expect(await bridgeCall(dir, "kleaf_any")).toBe(failureText(OTHER_SESSION_FAILURE));
  }, 300_000);

  it("refuses to start without its pipe program", async () => {
    const { service } = await freshBusinessFile();
    const connector = createConnector(service, { dir: await connectorFolder(), pipeServer: join(nativeTarget(), "missing.exe") });

    await expect(connector.start()).rejects.toMatchObject({ code: "CONNECTOR_PIPE_REFUSED" });
    expect(connector.address()).toBeNull();
  });
});

describe.runIf(process.platform === "win32" && SECOND_ACCOUNT)("the bridge, when another program holds the pipe's name", () => {
  const TOKEN = "kleaf_never_for_another_account";

  it("sends its token to no pipe that another Windows account made, and tells the agent kleaf is locked", async () => {
    const dir = await connectorFolder();
    const sent = await squat(dir, "second account");

    expect(await bridgeCall(dir, TOKEN)).toBe(failureText(LOCKED_FAILURE));
    expect(await sent()).toMatch(new RegExp(`\\\\${ACCOUNT} was sent 0 bytes: $`, "i"));
  }, 300_000);

  // The control: the same pipe made by this account is the app's as far as the bridge can tell.
  it("sends its token to a pipe this account made", async () => {
    const dir = await connectorFolder();
    const sent = await squat(dir, "self");

    expect(await bridgeCall(dir, TOKEN)).toBe(failureText(LOCKED_FAILURE));
    expect(await sent()).toContain(TOKEN);
  }, 300_000);
});

describe.runIf(process.platform === "win32" && SECOND_ACCOUNT)("a client running as another Windows account", () => {
  it("cannot open the pipe", async () => {
    const { pipe } = await listening();

    expect(await open(pipe, "second account")).toMatch(new RegExp(`\\\\${ACCOUNT} was denied$`, "i"));
    expect(await open(pipe, "self")).toMatch(/ connected: \{"ready":true\}$/);
  }, 300_000);

  it("is refused by the check of its user when the pipe itself would let it in", async () => {
    const { pipe } = await listening("agent-pipe-open.exe");

    expect(await open(pipe, "second account")).toMatch(new RegExp(`\\\\${ACCOUNT} connected: \\{"refused":".*OTHER_USER.*it comes from another user account on this computer.*"\\}$`, "i"));
    expect(await open(pipe, "self")).toMatch(/ connected: \{"ready":true\}$/);
  }, 300_000);
});
