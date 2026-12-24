// Seam 2: the MCP protocol. A deterministic client on the official MCP
// TypeScript SDK v2, with no AI model, starts the shipped bridge (kleaf-mcp,
// built by tests/local/native-setup.ts) over stdio, as an agent's client does,
// against a real local service with a fresh business file and its local
// connector on a Unix socket in a temporary 0700 folder (on Windows, on a named
// pipe named after that folder; tests/local/mcp-windows-pipe.test.ts has what
// only Windows does). It covers both protocol eras, the tools, the instructions
// and prompts, the row cap and the per-grant rate limit (spec stories 131 and 136).
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { createConnector, nativeParts, nativePeerUid } from "../../src/local/connector";
import { BRIDGE as BRIDGE_NAME, nativeTarget } from "../../native/build";
import { CONNECTOR } from "../../../desktop/layout.mjs";
import { CONNECTOR_ENV } from "../../../src/shared/connector";
import { mutate, freshBusinessFile, PASSPHRASE, SETUP, type ServiceOptions, addLocation } from "./helpers";

const NATIVE = nativeTarget();
const BRIDGE = join(NATIVE, BRIDGE_NAME);
const WINDOWS = process.platform === "win32";
/** The refusal of a call to an app that is locked, closed or has its connector off. */
const LOCKED = { error: expect.objectContaining({ code: "LOCKED", retry: "after_person", next: expect.stringContaining("unlock the business file") }) };
type Era = "legacy" | "modern" | "auto";

/** A socket folder with a short path: a Unix socket path has a length limit (104 bytes on macOS). */
async function socketFolder() {
  const dir = await mkdtemp(join(tmpdir(), "kleaf-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "connector");
}

/** The seeded inventory's cost, selling and wholesale prices, as JSON writes them. */
const SEEDED_PRICES = /7\.63|18\.47|12\.91|0\.87|3\.29|price|cost|wholesale/i;

/**
 * A running app: an unlocked business file with a few catalog items, two
 * inventory items with prices and stock at two locations, and the local
 * connector on.
 */
async function runningApp(options: { peerUid?: (fd: number) => number; service?: ServiceOptions } = {}) {
  const file = await freshBusinessFile(options.service);
  const { service } = file;
  const shop = await addLocation(service);
  const warehouse = await addLocation(service, "Warehouse", "warehouse");
  for (const [customName, defaultPrice] of [["Coffee beans 1kg", 18.4], ["Espresso cup", 3.2], ["Milk frother", 59]] as const) {
    await mutate(service, "catalog.upsertCatalogItem", { customName, defaultPrice, vatRate: 24, manualTemplate: { templateName: customName } });
  }
  const beans = await mutate(service, "inventory.upsertInventoryItem", {
    sku: "BEAN-1",
    name: "Coffee beans 1kg",
    unit: "kg",
    costPrice: 7.63,
    sellingPrice: 18.47,
    wholesalePrice: 12.91,
    currentStock: 12,
    locationId: warehouse.publicId,
  });
  const cups = await mutate(service, "inventory.upsertInventoryItem", {
    sku: "CUP-1",
    name: "Espresso cup",
    costPrice: 0.87,
    sellingPrice: 3.29,
    currentStock: 30,
    locationId: shop.publicId,
  });
  const stock = [
    { id: beans.id, sku: "BEAN-1", name: "Coffee beans 1kg", unit: "kg", location: { id: warehouse.publicId, name: "Warehouse" }, quantityOnHand: 12 },
    { id: cups.id, sku: "CUP-1", name: "Espresso cup", unit: "pcs", location: { id: shop.publicId, name: "Shop" }, quantityOnHand: 30 },
  ];
  const dir = await socketFolder();
  const connector = createConnector(service, { dir, ...nativeParts(NATIVE), ...(options.peerUid ? { peerUid: options.peerUid } : {}) });
  await connector.start();
  onTestFinished(() => connector.stop());
  const grant = async (agentName = "Claude Desktop") =>
    (await mutate(service, "agentGrants.createGrant", { agentName })) as { id: string; token: string };
  return { ...file, dir, connector, grant, stock };
}

/** Starts the shipped bridge the way an agent's MCP client does, and connects to it. */
async function agent(dir: string, token: string | undefined, era: Era = "legacy") {
  const transport = new StdioClientTransport({
    command: BRIDGE,
    env: { [CONNECTOR_ENV.dir]: dir, ...(token === undefined ? {} : { [CONNECTOR_ENV.grant]: token }) },
    stderr: "pipe",
  });
  const client = new Client(
    { name: "seam2-client", version: "1.0.0" },
    { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : era } },
  );
  await client.connect(transport);
  onTestFinished(() => client.close());
  type Reply = { items?: Array<{ id: string; name: string } & Record<string, unknown>>; truncated?: boolean; error?: Record<string, unknown> } & Record<string, any>;
  const run = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    // A refusal is JSON of one shape too: { error: { code, message, reason, next, retry } }.
    const reply = JSON.parse(result.content.map((block) => block.text).join("")) as Reply;
    expect(Boolean(result.isError)).toBe("error" in reply);
    return reply;
  };
  const search = (args: Record<string, unknown> = {}) => run("search_catalog", args);
  const stock = (args: Record<string, unknown> = {}) => run("stock_summary", args);
  return { client, run, search, stock, transport };
}

describe.each<Era>(["legacy", "modern"])("an agent's client on the %s protocol era", (era) => {
  it("lists the tools, and marks only change_records and update_record as ones that change records", async () => {
    const { dir, grant } = await runningApp();
    const { client } = await agent(dir, (await grant()).token, era);
    expect(client.getNegotiatedProtocolVersion()).toMatch(era === "modern" ? /^2026-07-28$/ : /^2025-/);

    const { tools } = await client.listTools();

    const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const changes = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
    expect(tools.map((tool) => [tool.name, tool.annotations])).toEqual([
      ["business_overview", readOnly],
      ["find_records", readOnly],
      ["search_catalog", readOnly],
      ["stock_summary", readOnly],
      ["list_operations", readOnly],
      ["read_records", readOnly],
      ["change_records", changes],
      ["update_record", changes],
    ]);
  });

  it("tells the agent's client how to work with kleaf, and offers its prompts", async () => {
    const { dir, grant } = await runningApp();
    const { client, run } = await agent(dir, (await grant()).token, era);

    expect(client.getInstructions()).toContain("business_overview");
    const { prompts } = await client.listPrompts();
    expect(prompts.length).toBeGreaterThan(3);
    for (const { name, arguments: takes = [] } of prompts) {
      const given = Object.fromEntries(takes.map((argument) => [argument.name, "Anna"]));
      const { messages } = await client.getPrompt({ name, arguments: given });
      expect(messages[0]).toMatchObject({ role: "user", content: { type: "text", text: expect.any(String) } });
    }
    expect(await run("business_overview")).toMatchObject({ business: { currency: expect.any(String) }, youMay: { change: false, areas: ["stock"] } });
  });

  it("adds a record and reads it back through the general tools, as far as the grant's switches go", async () => {
    const { dir, grant, service } = await runningApp();
    const { id, token } = await grant();
    const { run } = await agent(dir, token, era);
    const add = () => run("change_records", { operation: "customers.upsertCustomer", arguments: { fullName: "Bridge Made Co", country: "GR" } });

    expect(await add()).toMatchObject({
      error: { code: "AGENT_NOT_ALLOWED", message: expect.stringContaining("does not include the sales area"), next: expect.stringContaining("switch sales on"), retry: "after_person" },
    });
    await mutate(service, "agentGrants.updateGrant", { id, areas: ["sales", "stock"], canChange: true });

    const { operations } = await run("list_operations", { area: "sales" });
    expect(operations.find((op: { operation: string }) => op.operation === "customers.upsertCustomer")).toMatchObject({
      kind: "change",
      arguments: { fullName: "string", "email?": "string" },
    });
    const added = await add();
    expect(added).toMatchObject({ saved: true, result: { fullName: "Bridge Made Co" } });
    const listed = await run("read_records", { operation: "customers.listCustomers" });
    expect(listed.result.map((customer: { id: string }) => customer.id)).toEqual([added.result.id]);
    expect(await run("change_records", { operation: "customers.deleteCustomer", arguments: { id: added.result.id } })).toMatchObject({
      error: { code: "AGENT_NOT_ALLOWED", message: "No agent may use customers.deleteCustomer.", retry: "never" },
    });
    const { entries } = await mutate(service, "activity.list");
    expect(entries[0]).toMatchObject({ changeSource: "mcp:Claude Desktop", entityId: added.result.id });
  });

  it("reads the seeded stock levels, and no cost or selling price whatever the arguments", async () => {
    const { dir, grant, stock: seeded } = await runningApp();
    const { stock } = await agent(dir, (await grant()).token, era);

    expect(await stock()).toEqual({ items: seeded, total: 2, truncated: false });
    expect(await stock({ query: "cup-1", limit: 1 })).toEqual({ items: [seeded[1]], total: 1, truncated: false });
    const answers = [
      await stock({ query: "beans" }),
      await stock({ limit: 10_000 }),
    ];
    for (const answer of answers) expect(JSON.stringify(answer)).not.toMatch(SEEDED_PRICES);
    expect((await stock({ query: "7.63" })).items).toEqual([]);
    // Arguments the tool doesn't take are refused before anything is read.
    expect(await stock({ includePrices: true, fields: ["costPrice", "sellingPrice"] })).toMatchObject({
      error: { code: "VALIDATION_ERROR", details: { fields: [{ field: "includePrices" }, { field: "fields" }] } },
    });
  });

  it("returns at most 50 rows from either tool, clamping a larger limit and saying the result was truncated", async () => {
    const { dir, grant, service } = await runningApp();
    for (let n = 0; n < 55; n++) {
      await mutate(service, "catalog.upsertCatalogItem", { customName: `Filter ${n}`, defaultPrice: 2.5, manualTemplate: { templateName: `Filter ${n}` } });
      await mutate(service, "inventory.upsertInventoryItem", { sku: `FLT-${n}`, name: `Filter ${n}`, costPrice: 1.1, currentStock: n });
    }
    const { search, stock } = await agent(dir, (await grant()).token, era);

    for (const read of [search, stock]) {
      expect(await read({ limit: 10_000 })).toMatchObject({ items: { length: 50 }, truncated: true });
      expect(await read({ query: "filter", limit: 51 })).toMatchObject({ items: { length: 50 }, truncated: true });
      expect(await read()).toMatchObject({ items: { length: 20 }, truncated: true });
      expect(await read({ query: "espresso" })).toMatchObject({ items: { length: 1 }, truncated: false });
    }
  });

  it("refuses a grant's calls past its rate limit, without slowing another grant, and lets it read again after a minute", async () => {
    let clock = Date.parse("2026-11-25T10:00:00Z");
    const { dir, grant } = await runningApp({ service: { now: () => new Date(clock), agentCallsPerMinute: 3 } });
    const claude = await agent(dir, (await grant("Claude Desktop")).token, era);
    const cursor = await agent(dir, (await grant("Cursor")).token, era);

    expect((await claude.search()).items).toHaveLength(3);
    expect((await claude.stock()).items).toHaveLength(2);
    clock += 20_000;
    expect((await claude.search()).items).toHaveLength(3);
    const limited = {
      error: {
        code: "RATE_LIMITED",
        message: "kleaf allows an agent 3 requests a minute, and this agent has made them. Try again in 40 seconds.",
        retry: "after_waiting",
        retryAfterSeconds: 40,
      },
    };
    expect(await claude.stock()).toMatchObject(limited);
    expect(await claude.search()).toMatchObject(limited);
    // Another grant reads as usual meanwhile.
    expect((await cursor.stock()).items).toHaveLength(2);

    clock += 40_000; // the first call is a minute old
    expect((await claude.stock()).items).toHaveLength(2);
  });

  it("finds the seeded catalog items, with no prices", async () => {
    const { dir, grant } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    const found = await search({ query: "espresso" });
    expect(found.items?.map((item) => item.name)).toEqual(["Espresso cup"]);
    const all = await search();
    expect(all.items?.map((item) => item.name)).toEqual(["Coffee beans 1kg", "Espresso cup", "Milk frother"]);
    // The random ids are left out: one can contain "59".
    expect(JSON.stringify(all.items?.map(({ id: _id, ...item }) => item))).not.toMatch(/price|cost|18\.4|3\.2|59/i);
  });

  it("is refused with a missing, unknown or revoked token", async () => {
    const { dir, grant, service } = await runningApp();
    const claude = await grant();

    expect(await (await agent(dir, undefined, era)).search()).toMatchObject({ error: { message: expect.stringMatching(/no grant token/) } });
    expect(await (await agent(dir, `kleaf_${"x".repeat(43)}`, era)).search()).toMatchObject({
      error: { code: "AGENT_GRANT_REFUSED", message: expect.stringMatching(/refused this agent/), retry: "after_person" },
    });

    const { search } = await agent(dir, claude.token, era);
    expect((await search()).items).toHaveLength(3);
    await mutate(service, "agentGrants.revokeGrant", { id: claude.id });
    expect(await search()).toMatchObject({ error: { message: expect.stringMatching(/its grant was revoked/) } });
  });

  it("gets the locked error from a locked app, and works again after unlock", async () => {
    const { dir, grant, service, recoveryKey } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    await service.lock();
    expect(await search()).toEqual(LOCKED);
    await service.unlock({ recoveryKey });
    expect((await search()).items).toHaveLength(3);
  });

  it("refuses the old grant's token after a switch to another business file", async () => {
    const { dir, grant, service, path } = await runningApp();
    const { search } = await agent(dir, (await grant()).token, era);

    await service.create(join(path, "..", "Second business.kleaf"), PASSPHRASE, SETUP);
    expect(await search()).toMatchObject({ error: { message: expect.stringMatching(/refused this agent/) } });
  });
});

describe("the bridge with no app to reach", () => {
  it.each<Era>(["legacy", "auto"])("still lists the tool and gets the locked error from every call, without starting the app (%s client)", async (era) => {
    const open = await runningApp();
    const online = (await agent(open.dir, (await open.grant()).token)).client;
    const listed = await online.listTools();
    const dir = await socketFolder(); // no app listens here: closed, or its connector is off

    // A client that probes for the 2026 era first falls back to the 2025 handshake.
    const { client, search } = await agent(dir, `kleaf_${"x".repeat(43)}`, era);

    expect(await client.listTools()).toEqual(listed);
    expect(client.getInstructions()).toBe(online.getInstructions());
    const { prompts } = await client.listPrompts();
    expect(prompts).toEqual((await online.listPrompts()).prompts);
    // A prompt the person picks says it in words for them.
    await expect(client.getPrompt({ name: prompts[0]!.name })).rejects.toThrow(/kleaf is locked\. Open kleaf, unlock your business file/);
    expect(await search({ query: "coffee" })).toEqual(LOCKED);
    expect(await search()).toEqual(LOCKED);
    // Nothing was started: no socket appeared where the app would listen.
    if (!WINDOWS) await expect(stat(join(dir, CONNECTOR.socket))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(__dirname, "../../native/kleaf-mcp.c"), "utf8")).not.toMatch(
      /\b(exec\w*|posix_spawn\w*|fork|system|popen|CreateProcess\w*|ShellExecute\w*|WinExec|_w?spawn\w*)\s*\(/,
    );
  });

  it("reaches the app once it is running, with the same client still connected", async () => {
    const { service, dir, connector, grant } = await runningApp();
    const { token } = await grant();
    await connector.stop();
    const { search } = await agent(dir, token);
    expect(await search()).toEqual(LOCKED);

    await connector.start();
    expect((await search()).items).toHaveLength(3);
    await connector.stop(); // the app quits
    expect(await search()).toEqual(LOCKED);
    expect(service.status().locked).toBe(false);
  });
});

describe("the bridge when the app goes away mid-call", () => {
  it("answers the calls it had relayed with the locked error, so the agent's client never hangs (SPE-27)", async () => {
    const { service, dir, connector, grant } = await runningApp();
    const { search, client } = await agent(dir, (await grant()).token);
    expect((await search()).items).toHaveLength(3);

    // The next call is held inside the app, then the app quits (or its connector is turned off).
    let reached!: () => void;
    const inside = new Promise<void>((resolve) => (reached = resolve));
    const dispatch = service.dispatch;
    service.dispatch = async (...args) => {
      reached();
      await new Promise(() => undefined); // never answers
      return dispatch(...args);
    };
    onTestFinished(() => void (service.dispatch = dispatch));
    const held = [search(), search({ query: "cup" })];
    await inside;
    await connector.stop();

    for (const answer of await Promise.all(held)) expect(answer).toEqual(LOCKED);
    // The bridge keeps serving: the next call is answered too.
    expect(await search()).toEqual(LOCKED);
    expect((await client.listTools()).tools).toHaveLength(8);
  }, 20_000);
});

describe("the local connector", () => {
  it.skipIf(WINDOWS)("listens only on a Unix socket in a folder only this OS user can open", async () => {
    const { dir, connector } = await runningApp();

    expect(connector.address()).toBe(join(dir, CONNECTOR.socket));
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, CONNECTOR.socket))).isSocket()).toBe(true);
  });

  it.skipIf(WINDOWS)("refuses a connection from another OS user", async () => {
    const { dir, grant } = await runningApp({ peerUid: () => process.getuid!() + 1 });
    const { search } = await agent(dir, (await grant()).token);

    expect(await search()).toMatchObject({ error: { code: "OTHER_USER", message: expect.stringMatching(/another user account/) } });
  });

  it.skipIf(WINDOWS)("checks the peer's OS user through its native code", async () => {
    const { dir } = await runningApp();
    const peerUid = nativePeerUid(NATIVE);
    const socket = connect(join(dir, CONNECTOR.socket));
    onTestFinished(() => void socket.destroy());
    await new Promise((resolve) => socket.once("connect", resolve));

    expect(peerUid((socket as unknown as { _handle: { fd: number } })._handle.fd)).toBe(process.getuid!());
  });

  it("shows the client an agent reports as the grant's label only", async () => {
    const { dir, grant, service } = await runningApp();
    const claude = await grant("Claude Desktop");
    const { search } = await agent(dir, claude.token);
    await search();

    expect(await mutate(service, "agentGrants.listGrants")).toEqual([
      expect.objectContaining({ id: claude.id, agentName: "Claude Desktop", clientLabel: "seam2-client 1.0.0" }),
    ]);
  });

  it("marks a grant as connected while its agent's bridge is attached, and not after it leaves", async () => {
    const { dir, grant, service } = await runningApp();
    const claude = await grant("Claude Desktop");
    const other = await grant("Codex");
    const connected = async () =>
      Object.fromEntries(
        ((await mutate(service, "agentGrants.listGrants")) as Array<{ id: string; connected: boolean }>).map((row) => [row.id, row.connected]),
      );
    expect(await connected()).toEqual({ [claude.id]: false, [other.id]: false });

    const { client, search } = await agent(dir, claude.token);
    await search();
    expect(await connected()).toEqual({ [claude.id]: true, [other.id]: false });

    await client.close();
    await expect.poll(connected).toEqual({ [claude.id]: false, [other.id]: false });
  });
});
