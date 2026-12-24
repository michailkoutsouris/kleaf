// Seam 2 with a second OS account (spec story 135, macOS and Linux): an agent's
// client running as another user account on the computer cannot use the local
// connector. The 0700 folder keeps it from the socket; with the folder opened
// up, the app's native peer check still refuses it. CI names an account it may
// run commands as with `sudo -n -u` in KLEAF_SECOND_ACCOUNT; without one the
// suite is skipped.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { failureText, LOCKED_FAILURE, OTHER_USER_FAILURE } from "../../src/local/agent-errors";
import { createConnector, nativePeerUid } from "../../src/local/connector";
import { BRIDGE, nativeTarget } from "../../native/build";
import { CONNECTOR } from "../../../desktop/layout.mjs";
import { CONNECTOR_ENV } from "../../../src/shared/connector";
import { freshBusinessFile } from "./helpers";

const ACCOUNT = process.env.KLEAF_SECOND_ACCOUNT;
const usable = (() => {
  if (!ACCOUNT || process.platform === "win32") return false;
  try {
    execFileSync("sudo", ["-n", "-u", ACCOUNT, "true"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** The app, with its connector on, and a grant whose token the other account's agent is given. */
async function runningApp() {
  const { service } = await freshBusinessFile();
  await service.dispatch("locations.upsertLocation", { name: "Shop", type: "store", clientMutationId: crypto.randomUUID() }, "desktop");
  await service.dispatch(
    "catalog.upsertCatalogItem",
    { customName: "Coffee beans 1kg", manualTemplate: { templateName: "Beans" }, clientMutationId: crypto.randomUUID() },
    "desktop",
  );
  // Under /tmp, not the per-user temp folder (0700 on macOS), with the bridge copied in:
  // only the connector's own folder keeps the other account out.
  const parent = await mkdtemp("/tmp/kleaf-");
  onTestFinished(() => rm(parent, { recursive: true, force: true }));
  await chmod(parent, 0o711);
  await copyFile(join(nativeTarget(), BRIDGE), join(parent, BRIDGE));
  await chmod(join(parent, BRIDGE), 0o755);
  const dir = join(parent, "connector");
  const connector = createConnector(service, { dir, peerUid: nativePeerUid(nativeTarget()) });
  await connector.start();
  onTestFinished(() => connector.stop());
  const { token } = (await service.dispatch(
    "agentGrants.createGrant",
    { agentName: "Claude Desktop", clientMutationId: crypto.randomUUID() },
    "desktop",
  )) as { token: string };
  return { dir, token };
}

/** The shipped bridge started as the other account, with the stolen token. */
async function otherAccountsAgent(dir: string, token: string) {
  const client = new Client({ name: "other-account", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: "sudo",
      args: ["-n", "-u", ACCOUNT!, "env", `${CONNECTOR_ENV.dir}=${dir}`, `${CONNECTOR_ENV.grant}=${token}`, join(dir, "..", BRIDGE)],
      stderr: "pipe",
    }),
  );
  onTestFinished(() => client.close());
  const result = (await client.callTool({ name: "search_catalog", arguments: {} })) as {
    isError?: boolean;
    content: Array<{ text: string }>;
  };
  return { isError: result.isError, text: result.content[0]!.text };
}

describe.runIf(usable)("an agent's client running as another OS account", () => {
  it("cannot reach the socket in the connector's 0700 folder", async () => {
    const { dir, token } = await runningApp();

    expect(await otherAccountsAgent(dir, token)).toEqual({ isError: true, text: failureText(LOCKED_FAILURE) });
  });

  it("is refused by the peer check when the socket is reachable", async () => {
    const { dir, token } = await runningApp();
    await chmod(dir, 0o711);
    await chmod(join(dir, CONNECTOR.socket), 0o666);

    expect(await otherAccountsAgent(dir, token)).toEqual({ isError: true, text: failureText(OTHER_USER_FAILURE) });
  });
});
