// Seam 2 on Windows (spec story 135): what the local connector's named pipe keeps
// out. The pipe program the app starts (native/agent-pipe.c) makes the pipe for
// this logon session only and refuses clients from the network, and it checks each
// client's user. That check can't be reached past the pipe's own security, so the
// tests also run agent-pipe-open.exe, the same program built with a pipe anyone
// may open (tests/local/native-setup.ts). CI names a second local account in
// KORVIN_SECOND_ACCOUNT, with its password; without one those tests are skipped.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";

import { createConnector } from "../../src/local/connector";
import { nativeTarget } from "../../native/build";
import { freshBusinessFile } from "./helpers";

const ACCOUNT = process.env.KORVIN_SECOND_ACCOUNT;
const SECOND_ACCOUNT = Boolean(ACCOUNT && process.env.KORVIN_SECOND_ACCOUNT_PASSWORD);

/** The pipe's name for a connector folder, as win-pipe.h writes it. */
const pipeFor = (dir: string) => `\\\\.\\pipe\\kleaf-agent.${dir.replace(/[\\/:]/g, "_")}`;

async function connectorFolder() {
  const parent = await mkdtemp(join(tmpdir(), "lmk-"));
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  return join(parent, "connector");
}

/** The app with its connector on, served by the shipped pipe program or the tests' open one. */
async function listening(program = "agent-pipe.exe") {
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
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(__dirname, "open-pipe-as-account.ps1"), "-Pipe", pipe.replace("\\\\.\\pipe\\", ""), ...(who === "self" ? ["-Self"] : [])],
      // Windows 11 arm64 takes up to 40 seconds to compile the script's C# the first time.
      { encoding: "utf8", timeout: 120_000 },
    )
  ).stdout.trim();

describe.runIf(process.platform === "win32")("the local connector's named pipe", () => {
  it("is one pipe named after this user's connector, and stops when the connector does", async () => {
    const { connector, dir, pipe } = await listening();

    expect(pipe).toBe(pipeFor(dir));
    expect(await reach(pipe)).toBe("connected");
    await connector.stop();
    expect(connector.address()).toBeNull();
    expect(await reach(pipe)).toBe("ENOENT");
  });

  it.each(["agent-pipe.exe", "agent-pipe-open.exe"])("refuses a client that comes over the network (%s)", async (program) => {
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
    const connector = createConnector(service, { dir, pipeServer: join(nativeTarget(), "agent-pipe.exe") });

    await expect(connector.start()).rejects.toMatchObject({
      code: "CONNECTOR_PIPE_REFUSED",
      message: expect.stringMatching(/^kleaf could not open a private connection for agents on this computer, so the local connector stays off\. .*could not be created/),
    });
    expect(connector.address()).toBeNull();
  });

  it("refuses to start without its pipe program", async () => {
    const { service } = await freshBusinessFile();
    const connector = createConnector(service, { dir: await connectorFolder(), pipeServer: join(nativeTarget(), "missing.exe") });

    await expect(connector.start()).rejects.toMatchObject({ code: "CONNECTOR_PIPE_REFUSED" });
    expect(connector.address()).toBeNull();
  });
});

describe.runIf(process.platform === "win32" && SECOND_ACCOUNT)("a client running as another Windows account", () => {
  it("cannot open the pipe", async () => {
    const { pipe } = await listening();

    expect(await open(pipe, "second account")).toMatch(new RegExp(`\\\\${ACCOUNT} was denied$`, "i"));
    expect(await open(pipe, "self")).toMatch(/ connected: \{"ready":true\}$/);
  }, 300_000);

  it("is refused by the check of its user when the pipe itself would let it in", async () => {
    const { pipe } = await listening("agent-pipe-open.exe");

    expect(await open(pipe, "second account")).toMatch(new RegExp(`\\\\${ACCOUNT} connected: \\{"refused":"kleaf refused this connection: it comes from another user account on this computer\\."\\}$`, "i"));
    expect(await open(pipe, "self")).toMatch(/ connected: \{"ready":true\}$/);
  }, 300_000);
});
