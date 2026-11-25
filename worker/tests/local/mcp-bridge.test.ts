// Seam 2: the MCP protocol. A deterministic client on the official MCP
// TypeScript SDK v2, with no AI model, starts the shipped bridge (lmk-mcp,
// built by tests/local/native-setup.ts) over stdio, as an agent's client does,
// against a real local service with a fresh business file and its local
// connector on a Unix socket in a temporary 0700 folder.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { createConnector, nativePeerUid } from "../../src/local/connector";
import type { LocalService } from "../../src/local/service";
import { nativeTarget } from "../../native/build";
import { freshBusinessFile, PASSPHRASE } from "./helpers";

const NATIVE = nativeTarget();
const BRIDGE = join(NATIVE, "lmk-mcp");
const LOCKED = /^LM Korvin is locked\./;
type Era = "legacy" | "modern" | "auto";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, { clientMutationId: crypto.randomUUID(), ...args }, "desktop") as Promise<any>;

/** A socket folder with a short path: a Unix socket path has a length limit (104 bytes on macOS). */
async function socketFolder() {
  const dir = await mkdtemp(join(tmpdir(), "lmk-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "connector");
}

/** A running app: an unlocked business file with a few catalog items, and the local connector on. */
async function runningApp(options: { peerUid?: (fd: number) => number } = {}) {
  const file = await freshBusinessFile();
  const { service } = file;
  await call(service, "locations.upsertLocation", { name: "Shop", type: "store" });
  for (const [customName, defaultPrice] of [["Coffee beans 1kg", 18.4], ["Espresso cup", 3.2], ["Milk frother", 59]] as const) {
    await call(service, "catalog.upsertCatalogItem", { customName, defaultPrice, vatRate: 24, manualTemplate: { templateName: customName } });
  }
  const dir = await socketFolder();
  const connector = createConnector(service, { dir, peerUid: options.peerUid ?? nativePeerUid(NATIVE) });
  await connector.start();
  onTestFinished(() => connector.stop());
  const grant = async (agentName = "Claude Desktop") =>
    (await call(service, "agentGrants.createGrant", { agentName })) as { id: string; token: string };
  return { ...file, dir, connector, grant };
}

/** Starts the shipped bridge the way an agent's MCP client does, and connects to it. */
async function agent(dir: string, token: string | undefined, era: Era = "legacy") {
  const transport = new StdioClientTransport({
    command: BRIDGE,
    env: { LMK_CONNECTOR_DIR: dir, ...(token === undefined ? {} : { LMK_GRANT: token }) },
    stderr: "pipe",
  });
  const client = new Client(
    { name: "seam2-client", version: "1.0.0" },
    { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : era } },
  );
  await client.connect(transport);
  onTestFinished(() => client.close());
  const search = async (args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name: "search_catalog", arguments: args })) as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    const text = result.content.map((block) => block.text).join("");
    return result.isError ? { error: text } : { items: JSON.parse(text) as Array<{ id: string; name: string }> };
  };
  return { client, search, transport };
}

describe.each<Era>(["legacy", "modern"])("an agent's client on the %s protocol era", (era) => {
  it("lists catalog search as the only tool, read-only", async () => {
    const { dir, grant } = await runningApp();
    const { client } = await agent(dir, (await grant()).token, era);
    if (era === "modern") expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");

    const { tools } = await client.listTools();

    expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
      ["search_catalog", { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }],
    ]);
  });

  it("finds the seeded catalog items, with no prices", async () => {
    const { dir, grant } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    const found = await search({ query: "espresso" });
    expect(found.items?.map((item) => item.name)).toEqual(["Espresso cup"]);
    const all = await search();
    expect(all.items?.map((item) => item.name)).toEqual(["Coffee beans 1kg", "Espresso cup", "Milk frother"]);
    expect(JSON.stringify(all)).not.toMatch(/price|cost|18\.4|3\.2|59/i);
  });

  it("is refused with a missing, unknown or revoked token", async () => {
    const { dir, grant, service } = await runningApp();
    const claude = await grant();

    expect(await (await agent(dir, undefined, era)).search()).toEqual({ error: expect.stringMatching(/no grant token/) });
    expect(await (await agent(dir, `lmk_${"x".repeat(43)}`, era)).search()).toEqual({
      error: expect.stringMatching(/refused this agent/),
    });

    const { search } = await agent(dir, claude.token, era);
    expect((await search()).items).toHaveLength(3);
    await call(service, "agentGrants.revokeGrant", { id: claude.id });
    expect(await search()).toEqual({ error: expect.stringMatching(/its grant was revoked/) });
  });

  it("gets the locked error from a locked app, and works again after unlock", async () => {
    const { dir, grant, service, recoveryKey } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    await service.lock();
    expect(await search()).toEqual({ error: expect.stringMatching(LOCKED) });
    await service.unlock({ recoveryKey });
    expect((await search()).items).toHaveLength(3);
  });

  it("refuses the old grant's token after a switch to another business file", async () => {
    const { dir, grant, service, path } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    await service.create(join(path, "..", "Second business.korvin"), PASSPHRASE);
    expect(await search()).toEqual({ error: expect.stringMatching(/refused this agent/) });
  });
});

describe("the bridge with no app to reach", () => {
  it.each<Era>(["legacy", "auto"])("still lists the tool and gets the locked error from every call, without starting the app (%s client)", async (era) => {
    const open = await runningApp();
    const listed = await (await agent(open.dir, (await open.grant()).token)).client.listTools();
    const dir = await socketFolder(); // no app listens here: closed, or its connector is off

    // A client that probes for the 2026 era first falls back to the 2025 handshake.
    const { client, search } = await agent(dir, `lmk_${"x".repeat(43)}`, era);

    expect(await client.listTools()).toEqual(listed);
    expect(await search({ query: "coffee" })).toEqual({ error: expect.stringMatching(LOCKED) });
    expect(await search()).toEqual({ error: expect.stringMatching(LOCKED) });
    // Nothing was started: no socket appeared where the app would listen.
    await expect(stat(join(dir, "agent.sock"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(__dirname, "../../native/lmk-mcp.c"), "utf8")).not.toMatch(/\b(exec\w*|posix_spawn\w*|fork|system|popen)\s*\(/);
  });

  it("reaches the app once it is running, with the same client still connected", async () => {
    const { service, dir, connector, grant } = await runningApp();
    const { token } = await grant();
    await connector.stop();
    const { search } = await agent(dir, token);
    expect(await search()).toEqual({ error: expect.stringMatching(LOCKED) });

    await connector.start();
    expect((await search()).items).toHaveLength(3);
    await connector.stop(); // the app quits
    expect(await search()).toEqual({ error: expect.stringMatching(LOCKED) });
    expect(service.status().locked).toBe(false);
  });
});

describe("the local connector", () => {
  it("listens only on a Unix socket in a folder only this OS user can open", async () => {
    const { dir, connector } = await runningApp();

    expect(connector.address()).toBe(join(dir, "agent.sock"));
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "agent.sock"))).isSocket()).toBe(true);
  });

  it("refuses a connection from another OS user", async () => {
    const { dir, grant } = await runningApp({ peerUid: () => process.getuid!() + 1 });
    const { search } = await agent(dir, (await grant()).token);

    expect(await search()).toEqual({ error: expect.stringMatching(/another user account/) });
  });

  it("checks the peer's OS user through its native code", async () => {
    const { dir } = await runningApp();
    const peerUid = nativePeerUid(NATIVE);
    const socket = connect(join(dir, "agent.sock"));
    onTestFinished(() => void socket.destroy());
    await new Promise((resolve) => socket.once("connect", resolve));

    expect(peerUid((socket as unknown as { _handle: { fd: number } })._handle.fd)).toBe(process.getuid!());
  });

  it("shows the client an agent reports as the grant's label only", async () => {
    const { dir, grant, service } = await runningApp();
    const claude = await grant("Claude Desktop");
    const { search } = await agent(dir, claude.token);
    await search();

    expect(await call(service, "agentGrants.listGrants")).toEqual([
      expect.objectContaining({ id: claude.id, agentName: "Claude Desktop", clientLabel: "seam2-client 1.0.0" }),
    ]);
  });
});
