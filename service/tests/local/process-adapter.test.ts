import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createConnector, nativeParts } from "../../src/local/connector";
import { createProcessAdapter } from "../../src/local/process-adapter";
import { nativeTarget } from "../../native/build";
import { createLocalService } from "../../src/local/service";
import { PASSPHRASE, SETUP, tempFolder } from "./helpers";

/** The adapter the desktop shell's utility process runs, over a fresh service. */
async function adapter({ testBuild = false } = {}) {
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  const path = join(await tempFolder(), "Desktop business.kleaf");
  // After the folder is made: the last registered runs first, and Windows deletes no folder whose file is open.
  onTestFinished(async () => void (await service.lock()));
  const handle = createProcessAdapter(service, undefined, { testBuild });
  const api = (name: string, args: unknown, method = "POST") =>
    handle({ op: "api", method, path: `/api/rpc/${name}`, body: JSON.stringify(args) });
  return { handle, api, path };
}

describe("desktop process adapter", () => {
  it("creates a business file, serves the RPC client's /api/rpc shape and reports lock state", async () => {
    const { handle, api, path } = await adapter();

    expect(await handle({ op: "status" })).toEqual({ status: 200, body: { path: null, locked: true, keyringSlot: false } });
    const created = await handle({ op: "create", path, passphrase: PASSPHRASE, setup: { country: "OTHER", currency: "NOK" } });
    expect(created).toMatchObject({ status: 200, body: { recoveryKey: expect.stringMatching(/^[A-Z2-7-]+$/) } });
    expect(await api("settings.getSettings", {})).toMatchObject({ status: 200, body: { country: "OTHER", currency: "NOK" } });

    expect(
      await api("customers.upsertCustomer", { fullName: "Desktop Customer", country: "GR", clientMutationId: "c1" }),
    ).toMatchObject({ status: 200, body: { fullName: "Desktop Customer" } });
    expect(await api("customers.listCustomers", {})).toMatchObject({
      status: 200,
      body: [expect.objectContaining({ fullName: "Desktop Customer" })],
    });
    expect(await handle({ op: "status" })).toMatchObject({ status: 200, body: { path, locked: false, keyringSlot: false } });
  });

  it("refuses a business country without a preset, creating nothing", async () => {
    const { handle, path } = await adapter();

    expect(await handle({ op: "create", path, passphrase: PASSPHRASE, setup: { country: "XX" } })).toMatchObject({
      status: 400,
      body: { code: "UNKNOWN_BUSINESS_COUNTRY" },
    });
    expect(await handle({ op: "status" })).toMatchObject({ body: { path: null } });
  });

  it("reports the database settings the open business file runs with, so the packaged app can be checked", async () => {
    const { handle, path } = await adapter({ testBuild: true });
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    const { body } = (await handle({ op: "connectionSettings" })) as { body: Record<string, unknown> };
    const shipped = { journalMode: "wal", synchronous: 2, tempStore: 2, foreignKeys: 1, cipher: "sqlcipher", legacy: "4" };
    expect(body).toEqual({
      writer: expect.objectContaining({ ...shipped, queryOnly: 0 }),
      reader: expect.objectContaining({ ...shipped, queryOnly: 1 }),
    });

    await handle({ op: "lock" });
    expect(await handle({ op: "status" })).toEqual({ status: 200, body: { path, locked: true, keyringSlot: false } });
  });

  it("answers the test-only database settings as an unknown operation outside a test build", async () => {
    const { handle, path } = await adapter();
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    expect(await handle({ op: "connectionSettings" })).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
  });

  it("refuses API calls while locked and says when the passphrase is wrong", async () => {
    const { handle, api, path } = await adapter();
    const { body } = (await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP })) as {
      body: { recoveryKey: string };
    };

    expect(await handle({ op: "lock" })).toEqual({ status: 200, body: null });
    expect(await api("customers.listCustomers", {})).toMatchObject({ status: 423, body: { code: "LOCKED" } });
    expect(await handle({ op: "unlock", secret: { passphrase: "wrong" } })).toMatchObject({
      status: 401,
      body: { code: "WRONG_PASSPHRASE", message: "The passphrase is not correct." },
    });
    expect(await handle({ op: "unlock", secret: { recoveryKey: body.recoveryKey } })).toEqual({
      status: 200,
      body: null,
    });
    expect(await api("customers.listCustomers", {})).toEqual({ status: 200, body: [] });
  });

  it("opens another business file locked", async () => {
    const { handle, path } = await adapter();
    const other = join(await tempFolder(), "Other business.kleaf");
    await handle({ op: "create", path: other, passphrase: PASSPHRASE, setup: SETUP });
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    expect(await handle({ op: "open", path: other })).toEqual({ status: 200, body: null });
    expect(await handle({ op: "status" })).toEqual({ status: 200, body: { path: other, locked: true, keyringSlot: false } });
  });

  it("adds and removes the keyring slot, and unlocks with its secret", async () => {
    const { handle, path } = await adapter();
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    expect(await handle({ op: "addKeyringSlot", passphrase: "wrong" })).toMatchObject({
      status: 401,
      body: { code: "WRONG_PASSPHRASE" },
    });
    const added = (await handle({ op: "addKeyringSlot", passphrase: PASSPHRASE })) as { body: { keyringSecret: string } };
    expect(added).toMatchObject({ status: 200, body: { keyringSecret: expect.any(String) } });
    expect(await handle({ op: "status" })).toMatchObject({ body: { keyringSlot: true } });

    await handle({ op: "lock" });
    expect(await handle({ op: "unlock", secret: { keyringSecret: added.body.keyringSecret } })).toEqual({
      status: 200,
      body: null,
    });

    expect(await handle({ op: "removeKeyringSlot" })).toEqual({ status: 200, body: null });
    await handle({ op: "lock" });
    expect(await handle({ op: "unlock", secret: { keyringSecret: added.body.keyringSecret } })).toMatchObject({
      status: 401,
      body: { code: "WRONG_KEYRING_SECRET" },
    });
  });

  it("serves only POST /api/rpc/<name> through the api operation, and refuses unknown operations", async () => {
    const { handle, api, path } = await adapter();
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    expect(await api("customers.listCustomers", {}, "GET")).toMatchObject({ status: 404 });
    expect(
      await handle({ op: "api", method: "POST", path: "/api/lifecycle/lock", body: "{}" }),
    ).toMatchObject({ status: 404 });
    expect(await handle({ op: "api", method: "POST", path: "/api/rpc/customers.listCustomers", body: "{" })).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_ERROR" },
    });
    expect(await handle({ op: "format-disk" } as never)).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
  });

  it("backs up into the chosen folder, reports the last backup and restores into a new business file", async () => {
    const { handle, api, path } = await adapter();
    const { body } = (await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP })) as {
      body: { recoveryKey: string };
    };
    await api("customers.upsertCustomer", { fullName: "Backed Up Customer", country: "GR", clientMutationId: "c1" });
    const folder = await tempFolder();

    expect(await handle({ op: "backupStatus" })).toEqual({ status: 200, body: { folder: null, last: null } });
    expect(await handle({ op: "backUp" })).toMatchObject({ status: 409, body: { code: "NO_BACKUP_FOLDER" } });
    expect(await handle({ op: "setBackupFolder", path: folder })).toEqual({ status: 200, body: null });
    const backup = (await handle({ op: "backUp" })) as { status: number; body: { path: string } };
    expect(backup).toMatchObject({ status: 200, body: { ok: true, automatic: false, path: expect.stringContaining(folder) } });
    expect(await handle({ op: "backupStatus" })).toEqual({ status: 200, body: { folder, last: backup.body } });

    const restored = join(await tempFolder(), "Restored.kleaf");
    expect(
      await handle({ op: "restore", backupPath: backup.body.path, secret: { recoveryKey: body.recoveryKey }, path: restored }),
    ).toMatchObject({ status: 200, body: { ok: true, automatic: true } }); // the closed file's automatic backup
    expect(await handle({ op: "status" })).toMatchObject({ status: 200, body: { path: restored, locked: false, keyringSlot: false } });
    expect(await api("customers.listCustomers", {})).toMatchObject({
      status: 200,
      body: [expect.objectContaining({ fullName: "Backed Up Customer" })],
    });
    // The restored file's folder was made after the adapter, so it is deleted first: close the file before that.
    expect(await handle({ op: "lock" })).toMatchObject({ status: 200 });
  });

  it("runs the key lifecycle operations and answers a wrong passphrase with 401", async () => {
    const { handle, path } = await adapter();
    await handle({ op: "create", path, passphrase: PASSPHRASE, setup: SETUP });

    expect(
      await handle({ op: "changePassphrase", current: { passphrase: "wrong" }, newPassphrase: "new passphrase" }),
    ).toMatchObject({ status: 401, body: { code: "WRONG_PASSPHRASE" } });
    expect(
      await handle({ op: "changePassphrase", current: { passphrase: PASSPHRASE }, newPassphrase: "new passphrase" }),
    ).toEqual({ status: 200, body: null });

    const issued = (await handle({ op: "reissueRecoveryKey", passphrase: "new passphrase" })) as {
      body: { recoveryKey: string };
    };
    expect(issued.body.recoveryKey).toMatch(/^[A-Z2-7-]+$/);
    expect(await handle({ op: "confirmRecoveryKey", recoveryKey: issued.body.recoveryKey })).toEqual({
      status: 200,
      body: null,
    });

    expect(await handle({ op: "revealKey", passphrase: "new passphrase" })).toMatchObject({
      status: 200,
      body: { databaseKey: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    await handle({ op: "lock" });
    expect(await handle({ op: "unlock", secret: { recoveryKey: issued.body.recoveryKey } })).toEqual({
      status: 200,
      body: null,
    });
  });

  it("keeps the local connector off until it is turned on, and off again on request", async () => {
    const service = createLocalService({ argon2: ARGON2_FLOOR });
    onTestFinished(async () => void (await service.lock()));
    const dir = join(await mkdtemp(join(tmpdir(), "kleaf-")), "connector");
    onTestFinished(() => rm(join(dir, ".."), { recursive: true, force: true }));
    const connector = createConnector(service, { dir, ...nativeParts(nativeTarget()) });
    const handle = createProcessAdapter(service, connector);
    // The socket in the connector's folder; on Windows the named pipe, which is no file.
    const listening = async () => (process.platform === "win32" ? (connector.address() ? ["agent.sock"] : []) : readdir(dir).catch(() => []));

    expect(await handle({ op: "connectorStatus" })).toEqual({ status: 200, body: { on: false } });
    expect(await listening()).toEqual([]); // nothing listens anywhere

    expect(await handle({ op: "connector", on: true })).toEqual({ status: 200, body: { on: true } });
    expect(await listening()).toEqual(["agent.sock"]);
    expect(await handle({ op: "connectorStatus" })).toEqual({ status: 200, body: { on: true } });

    expect(await handle({ op: "connector", on: false })).toEqual({ status: 200, body: { on: false } });
    expect(await listening()).toEqual([]);
  });
});
