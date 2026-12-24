// Seam 3: business files across versions and crashes (#65, spec stories 19,
// 141 and 142). With KLEAF_APP set these drive the installed test build; CI
// runs them with all outbound traffic blocked and monitored.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  addAvatar,
  addCustomer,
  answerOpenDialog,
  appProcesses,
  createBusinessFile,
  customerId,
  goTo,
  launch,
  openBusinessDatabase,
  PASSPHRASE,
  recordMeasurements,
  revealedKey,
  rpc,
  storedAvatar,
  unlock,
  workspace,
} from "./app";
import { harnessEnv } from "../env";

let space: Awaited<ReturnType<typeof workspace>>;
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

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** SHA-256 of every file in a business file's folder, by name. */
async function fingerprint(folder: string) {
  const out: Record<string, string> = {};
  for (const name of (await readdir(folder)).sort()) out[name] = sha256(await readFile(join(folder, name)));
  return out;
}

/** Kills every process of the app at once, as a power cut or a crash would, and waits until they are gone. */
async function forceKill(running: ElectronApplication) {
  const pids = (await appProcesses(running)).map((p) => p.pid);
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch (error) {
      // Gone already: the app's other processes end with the first one killed.
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  }
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await expect.poll(() => pids.filter(alive), { timeout: 15_000 }).toEqual([]);
}

const uuid = () => crypto.randomUUID();
const IMPORTED = 5_000;

test("after a forced exit during writes, a copy of representative data reopens intact: no committed change lost, no partial transaction", async () => {
  test.setTimeout(300_000);
  ({ app, page } = await launch(space.userData));
  const original = join(space.dir, "Representative.kleaf");
  await createBusinessFile(app, page, original);
  // Representative data: imported customers, one with an attachment, all in History.
  const rows = Array.from({ length: 300 }, (_, i) => [`Representative ${i}`, i % 7 ? "GR" : "CY"]);
  await rpc(page, "customers.importCustomers", { rows, mapping: { fullName: 0, country: 1 }, clientMutationId: uuid() });
  const avatarOwner = await customerId(page, "Representative 0");
  await addAvatar(page, avatarOwner);
  const checksum = sha256(Buffer.from(await storedAvatar(page, avatarOwner), "base64"));
  await app.close();

  // The crash runs on a copy, opened in a fresh profile.
  const copy = join(space.dir, "Crash copy.kleaf");
  await cp(original, copy, { recursive: true });
  const userData = join(space.dir, "crash user data");
  ({ app, page } = await launch(userData));
  await answerOpenDialog(app, copy);
  await page.getByRole("button", { name: "Open your business file" }).click();
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();

  // Writes under way: saves one after another, each acknowledged, then one large import in flight.
  await page.evaluate(() => {
    const state = { acked: [] as string[] };
    (window as never as { crash: typeof state }).crash = state;
    void (async () => {
      for (let i = 0; ; i++) {
        const response = await fetch("/api/rpc/customers.upsertCustomer", {
          method: "POST",
          body: JSON.stringify({ fullName: `Crash save ${i}`, country: "GR", clientMutationId: crypto.randomUUID() }),
        });
        if (response.ok) state.acked.push((await response.json()).publicId);
      }
    })();
  });
  const acked = () => page.evaluate(() => [...(window as never as { crash: { acked: string[] } }).crash.acked]);
  await expect.poll(async () => (await acked()).length).toBeGreaterThan(20);
  await page.evaluate((count) => {
    void fetch("/api/rpc/customers.importCustomers", {
      method: "POST",
      body: JSON.stringify({
        rows: Array.from({ length: count }, (_, i) => [`Crash import ${i}`, "GR"]),
        mapping: { fullName: 0, country: 1 },
        clientMutationId: crypto.randomUUID(),
      }),
    });
  }, IMPORTED);
  await page.waitForTimeout(250);
  const committed = await acked(); // acknowledged before the kill: committed for certain
  await forceKill(app);
  app = undefined;

  ({ app, page } = await launch(userData));
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  const customers = await rpc(page, "customers.listCustomers");
  const ids = new Set(customers.map((c) => c.publicId));
  expect(committed.filter((id) => !ids.has(id))).toEqual([]); // no committed change lost
  expect(customers.filter((c) => c.fullName.startsWith("Representative "))).toHaveLength(rows.length);
  const imported = customers.filter((c) => c.fullName.startsWith("Crash import ")).length;
  expect([0, IMPORTED]).toContain(imported); // the import is all there or not at all
  // Each save is one transaction with its History entry: none shows without the other.
  for (const saved of customers.filter((c) => c.fullName.startsWith("Crash save "))) {
    const { entries } = await rpc(page, "activity.list", { entityId: saved.publicId });
    expect(entries, saved.fullName).toEqual([expect.objectContaining({ action: "create", entityId: saved.publicId })]);
  }
  expect(sha256(Buffer.from(await storedAvatar(page, avatarOwner), "base64"))).toBe(checksum);

  // SQLite's own checks on the closed file.
  const key = await revealedKey(page);
  await app.close();
  app = undefined;
  const db = openBusinessDatabase(join(copy, "business.db"), key);
  try {
    expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  } finally {
    db.close();
  }
  await recordMeasurements({
    crashRecovery: { acknowledgedSaves: committed.length, presentSaves: ids.size - rows.length - imported, importCommitted: imported > 0 },
  });
});

test("a business file from a newer version, one from before the baseline and a damaged one are explained, and left byte-identical", async () => {
  test.setTimeout(240_000);
  ({ app, page } = await launch(space.userData));
  const path = join(space.dir, "Explained.kleaf");
  await createBusinessFile(app, page, path);
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Explained Customer");
  const key = await revealedKey(page);
  await app.close();

  // A newer version's file: its migrations record lists one more migration than this build ships.
  const database = join(path, "business.db");
  let db = openBusinessDatabase(database, key);
  db.prepare(`INSERT INTO __drizzle_migrations ("hash", "created_at") VALUES ('a newer migration', 99999999999999)`).run();
  db.close();
  let before = await fingerprint(path);
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await expect(page.getByRole("heading", { name: "This business file needs a newer kleaf" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Update kleaf to open it.");
  await app.close();
  expect(await fingerprint(path)).toEqual(before);

  // From before the baseline: its first migration is not this build's baseline.
  db = openBusinessDatabase(database, key);
  db.prepare(`DELETE FROM __drizzle_migrations WHERE "hash" = 'a newer migration'`).run();
  // Drizzle's record has no integer key, so rows are found by rowid.
  const baseline = db.prepare(`SELECT rowid, "hash" FROM __drizzle_migrations ORDER BY rowid LIMIT 1`).all()[0] as { rowid: number; hash: string };
  db.prepare(`UPDATE __drizzle_migrations SET "hash" = 'an older first migration' WHERE rowid = ?`).run(baseline.rowid);
  db.close();
  before = await fingerprint(path);
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await expect(page.getByRole("heading", { name: "This business file is from an older kleaf" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Open it with the version that made it.");
  await app.close();
  expect(await fingerprint(path)).toEqual(before);

  // Damaged: the last page of the database, which holds records, is overwritten.
  db = openBusinessDatabase(database, key);
  db.prepare(`UPDATE __drizzle_migrations SET "hash" = ? WHERE rowid = ?`).run(baseline.hash, baseline.rowid);
  db.close();
  const bytes = await readFile(database);
  bytes.fill(0x5a, bytes.length - 2048, bytes.length - 1984);
  await writeFile(database, bytes);
  before = await fingerprint(path);
  ({ app, page } = await launch(space.userData));
  await unlock(page);
  await expect(page.getByRole("heading", { name: "This business file is damaged" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Restore your latest backup");
  await page.getByRole("button", { name: "Restore a backup" }).click();
  await expect(page.getByRole("heading", { name: "Restore a backup" })).toBeVisible();
  await app.close();
  expect(await fingerprint(path)).toEqual(before);
});

// Installing over an older version runs in two phases around the install
// (desktop.yml): KLEAF_UPGRADE_PHASE=older with the older build, then =newer
// with this one, sharing KLEAF_UPGRADE_DIR (the person's documents and the
// app's user data). Locally, KLEAF_MAIN can point the older phase at another
// checkout's unpackaged build.
test("installing over an older version keeps its business file: it unlocks with its records and attachment", async () => {
  const dir = harnessEnv("upgradeDir");
  const phase = harnessEnv("upgradePhase");
  test.skip(!dir || !phase, "set KLEAF_UPGRADE_DIR and KLEAF_UPGRADE_PHASE (older, then newer)");
  test.setTimeout(180_000);
  const userData = join(dir!, "user data");
  const expectedFile = join(dir!, "expected.json");
  ({ app, page } = await launch(userData));

  if (phase === "older") {
    await mkdir(dir!, { recursive: true });
    await createBusinessFile(app, page, join(dir!, "Installed over.kleaf"));
    await goTo(page, "/operations/customers");
    await addCustomer(page, "Installed Over Customer");
    const id = await customerId(page, "Installed Over Customer");
    await addAvatar(page, id);
    const checksum = sha256(Buffer.from(await storedAvatar(page, id), "base64"));
    await writeFile(expectedFile, JSON.stringify({ id, checksum }));
    return;
  }

  const expected = JSON.parse(await readFile(expectedFile, "utf8"));
  await unlock(page, PASSPHRASE);
  await expect(page.getByRole("heading", { name: "Unlock your business file" })).toBeHidden();
  expect(await customerId(page, "Installed Over Customer")).toBe(expected.id);
  expect(sha256(Buffer.from(await storedAvatar(page, expected.id), "base64"))).toBe(expected.checksum);
});
