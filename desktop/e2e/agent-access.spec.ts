// Agent access in the desktop app (spec stories 125-135): the local connector
// is off until it is turned on in Settings, and a grant made there lets the
// bridge an agent's client starts search the catalog, until the business file
// locks. Packaged (KLEAF_APP), it drives the bridge the package ships, and
// records its size for docs/adr/0005-mcp-bridge-native-relay.md.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { clickMenu, createBusinessFile, goTo, holdToConfirm, ISSUER_PROFILE, launch, mutate, PACKAGED, recordMeasurements, rpc, unlock, workspace } from "./app";
import { SHELL_ENV } from "../env";
import { APP_NAME, BUILD, CONNECTOR, bridgeFile } from "../layout.mjs";
import { CONNECTOR_ENV } from "../../src/shared/connector";
import packageJson from "../../package.json" with { type: "json" };

let space: Awaited<ReturnType<typeof workspace>>;
const WINDOWS = process.platform === "win32";
let app: ElectronApplication | undefined;
let page: Page;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

/** The bridge: the package's, or the one desktop/build.mjs built for running from source. */
async function bridgePath(app: ElectronApplication) {
  const bridge = bridgeFile(process.platform);
  if (PACKAGED) return join(await app.evaluate(() => process.resourcesPath), bridge);
  return fileURLToPath(new URL(`../../${BUILD.native}/${process.platform}-${process.arch}/${bridge}`, import.meta.url));
}

/** Starts the bridge as an agent's MCP client does and sends it JSON-RPC requests, one per line. */
function agent(bridge: string, env: Record<string, string>) {
  const child = spawn(bridge, [], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout });
  const waiting = new Map<number, (message: any) => void>();
  lines.on("line", (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
  let id = 0;
  const request = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((resolve) => {
      waiting.set(++id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const search = async (query: string) => {
    const { result } = await request("tools/call", { name: "search_catalog", arguments: { query } });
    const answer = JSON.parse(result.content[0].text);
    return result.isError ? answer : { items: answer.items };
  };
  /** Calls a tool and gives its JSON result, or its refusal: { error: { code, message, next, … } }. */
  const call = async (name: string, args: Record<string, unknown>) => {
    const { result } = await request("tools/call", { name, arguments: args });
    return JSON.parse(result.content[0].text) as Record<string, any>;
  };
  return { request, search, call, stop: () => child.kill() };
}

test("the local connector is off until turned on, and a grant made in Settings lets the bridge do what its switches allow until the business file locks", async () => {
  const connectorDir = join(space.dir, "connector");
  const socket = join(connectorDir, CONNECTOR.socket);
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.connectorDir]: connectorDir }));
  await createBusinessFile(app, page, join(space.dir, "Agents.kleaf"));
  // macOS and Linux listen on a socket in a folder of this user's; Windows on a named pipe, which is no file.
  if (!WINDOWS) expect(existsSync(socket)).toBe(false);

  await goTo(page, "/settings/organization?tab=agents");
  const section = page.getByRole("region", { name: "Agent access" });
  const connector = section.getByRole("switch", { name: "Local connector" });
  await expect(connector).not.toBeChecked();
  // The top bar says nothing about agents until they are set up on this computer.
  const indicator = page.locator("[data-agent-indicator]");
  await expect(indicator).toHaveCount(0);
  await section.getByRole("button", { name: "Set up MCP" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/including sending it to an online AI service/)).toBeVisible();
  await dialog.getByLabel("Agent name").fill("Claude Desktop");
  await dialog.getByRole("button", { name: "Create grant" }).click();
  const config = JSON.parse(await dialog.locator("pre").innerText()).mcpServers["kleaf"];
  expect(config.env[CONNECTOR_ENV.grant]).toMatch(/^kleaf_/);
  expect(config.env[CONNECTOR_ENV.dir]).toBe(connectorDir);
  expect(config.command).toBe(await bridgePath(app));
  if (!WINDOWS) {
    expect(statSync(socket).isSocket()).toBe(true);
    expect(statSync(connectorDir).mode & 0o777).toBe(0o700);
  }
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(section.getByText("Claude Desktop")).toBeVisible();
  await expect(indicator).toHaveAccessibleName("MCP ready");

  const bridge = await bridgePath(app);
  if (PACKAGED) await recordMeasurements({ mcpBridgeBytes: statSync(bridge).size });
  const client = agent(config.command, config.env);
  try {
    const opened = await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "e2e-client", version: "1.0.0" },
    });
    expect(opened.result.serverInfo).toEqual({ name: APP_NAME, title: APP_NAME, version: packageJson.version });
    expect(await client.search("anything")).toEqual({ items: [] });
    await expect(section.getByText(/Last connected from e2e-client 1\.0\.0/)).toBeVisible();
    // The top bar names the agent and how long ago it called, and pulses while its calls come.
    await expect(indicator).toHaveAccessibleName(/^MCP: Claude Desktop · /);
    await expect(indicator).toHaveAttribute("data-state", "working");

    // The grant's switches decide what the same agent reaches, from its next call. Its section opens folded.
    const grant = section.getByRole("group", { name: "Claude Desktop" });
    await grant.getByRole("button", { name: "Claude Desktop", exact: true }).click();
    const turn = async (name: string, on: boolean) => {
      await grant.getByRole("switch", { name }).click();
      await expect(grant.getByRole("switch", { name })).toBeChecked({ checked: on });
    };
    const add = () => client.call("change_records", { operation: "customers.upsertCustomer", arguments: { fullName: "Agent Made Co", country: "GR" } });
    expect(await add()).toMatchObject({ error: { code: "AGENT_NOT_ALLOWED", message: expect.stringContaining("does not include the sales area") } });
    // The areas sit under Advanced, folded away until asked for.
    await grant.getByRole("button", { name: "Advanced settings for Claude Desktop" }).click();
    await turn("Claude Desktop: Sales", true);
    expect(await add()).toMatchObject({ error: { message: expect.stringContaining("does not allow adding or changing records") } });
    await turn("Claude Desktop may add and change records", true);
    expect(await add()).toMatchObject({ result: { fullName: "Agent Made Co" } });
    await expect(grant.getByText(/Changes: 1, today 1/)).toBeVisible();
    // The person sees what the agent changed as it happens.
    await expect(page.getByText("Claude Desktop made a change")).toBeVisible();
    const listed = await client.call("read_records", { operation: "customers.listCustomers" });
    expect(listed.result.map((customer: { fullName: string }) => customer.fullName)).toEqual(["Agent Made Co"]);
    expect(await client.call("change_records", { operation: "customers.deleteCustomer", arguments: { id: listed.result[0].id } })).toMatchObject({
      error: { message: expect.stringContaining("No agent may use customers.deleteCustomer") },
    });
    await turn("Claude Desktop is on", false);
    expect(await client.search("anything")).toMatchObject({ error: { message: expect.stringContaining("its grant is paused") } });
    await turn("Claude Desktop is on", true);

    await clickMenu(app, "lock");
    expect(await client.search("anything")).toMatchObject({ error: { code: "LOCKED" } });
    await unlock(page);
    // The same agent, with no restart, reads again once the business file is unlocked.
    await expect.poll(() => client.search("anything")).toEqual({ items: [] });
    // The agent's client leaves: the top bar still names the agent last used, and how long ago.
    client.stop();
    await expect(indicator).toHaveAccessibleName(/^MCP: Claude Desktop · /);
    await connector.click();
    await expect(indicator).toHaveAccessibleName("MCP off");
  } finally {
    client.stop();
  }
});

test("an agent leaves a sale's receipt as a draft, and the person opens it from the notice and issues it", async () => {
  ({ app, page } = await launch(space.userData, { [SHELL_ENV.connectorDir]: join(space.dir, "connector") }));
  await createBusinessFile(app, page, join(space.dir, "Drafts.kleaf"));
  await mutate(page, "locations.upsertLocation", { name: "Workshop", type: "garage" });
  await mutate(page, "businessProfile.saveBusinessProfile", ISSUER_PROFILE);
  const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Eleni Georgiou", country: "GRC" });
  const item = await mutate(page, "catalog.upsertCatalogItem", { customName: "Boiler repair", defaultPrice: 50, itemType: "service", manualTemplate: { templateName: "Boiler repair" } });
  const sale = await mutate(page, "customerSales.upsertCustomerSale", {
    customerId: customer.publicId, date: "2026-11-02", paymentMethod: "cash", items: [{ catalogItemId: item.id, quantity: 1, unitPrice: 50 }],
  });

  await goTo(page, "/settings/organization?tab=agents");
  await page.getByRole("region", { name: "Agent access" }).getByRole("button", { name: "Set up MCP" }).click();
  const setup = page.getByRole("dialog");
  await setup.getByLabel("Agent name").fill("Claude Desktop");
  await setup.getByRole("button", { name: "Create grant" }).click();
  const config = JSON.parse(await setup.locator("pre").innerText()).mcpServers["kleaf"];
  await setup.getByRole("button", { name: "Done" }).click();
  const [grant] = await rpc(page, "agentGrants.listGrants");
  await mutate(page, "agentGrants.updateGrant", { id: grant!.id, areas: ["sales"], canChange: true });

  const client = agent(config.command, config.env);
  try {
    await client.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e-client", version: "1.0.0" } });
    const draft = () => client.call("change_records", { operation: "invoices.createCustomerSaleInvoice", arguments: { id: sale.id } });
    const made = await draft();
    expect(made).toMatchObject({ saved: true, result: { documentKind: "receipt", documentNumber: null } });
    expect(await client.call("change_records", { operation: "invoices.issueInvoice", arguments: { id: made.result.id, expectedVersion: made.result.version } })).toMatchObject({
      error: { code: "AGENT_NOT_ALLOWED", retry: "never" },
    });

    // The notice keeps a way to the draft, whose preview issues it.
    await page.locator("[data-notification-bell]").click();
    const notice = page.getByRole("complementary", { name: "Notifications" }).locator("[data-notification]", { hasText: "Claude Desktop made a change" });
    await notice.getByRole("button", { name: "View invoice" }).click();
    const preview = page.getByRole("dialog", { name: "Invoice preview" });
    await holdToConfirm(preview.getByRole("button", { name: "Hold to issue" }));
    await expect(preview.getByRole("article", { name: /RCT-00001/ })).toBeVisible();
    await expect(preview.getByRole("button", { name: "Save PDF" })).toBeEnabled();

    // Asked again, the agent is given the document the person issued.
    expect(await draft()).toMatchObject({ saved: false, result: { id: made.result.id, documentNumber: "RCT-00001" } });
    expect((await rpc(page, "invoices.listInvoices")).map((one) => one.documentNumber)).toEqual(["RCT-00001"]);
  } finally {
    client.stop();
  }
});
