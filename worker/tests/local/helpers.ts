import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { openConnection } from "../../src/local/database";
import { ARGON2_FLOOR, parseEnvelope, unwrapWithPassphrase } from "../../src/local/envelope";
import { BUSINESS_FILE, createLocalService } from "../../src/local/service";

export const PASSPHRASE = "correct horse battery staple";

/** A temp folder removed when the test ends. */
export async function tempFolder() {
  const dir = await mkdtemp(join(tmpdir(), "korvin-test-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * A fresh, unlocked business file in a temp folder. The passphrase slot uses
 * the RFC 9106 floor instead of a calibrated cost, so each test stays fast.
 */
export async function freshBusinessFile() {
  const path = join(await tempFolder(), "Test business.korvin");
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  const { recoveryKey } = await service.create(path, PASSPHRASE);
  onTestFinished(() => service.lock());
  return { service, path, recoveryKey };
}

/**
 * A second, read-only connection to a business file for raw-SQL assertions,
 * like the old handler scripts' own Postgres pool. It unwraps the data key
 * with the test passphrase, exactly as the service does.
 */
export async function inspect(path: string) {
  const envelope = parseEnvelope(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
  const dataKey = await unwrapWithPassphrase(envelope, PASSPHRASE);
  const conn = openConnection(join(path, BUSINESS_FILE.database), dataKey, { readOnly: true });
  onTestFinished(() => conn.raw.close());
  return {
    all: (sql: string, ...params: unknown[]) => conn.raw.prepare(sql).all(...params) as any[],
    close: () => conn.raw.close(),
  };
}

/** SHA-256 of every file in a folder, by name: proves a step changed nothing on disk. */
export async function fingerprint(folder: string) {
  const out: Record<string, string> = {};
  for (const name of (await readdir(folder)).sort()) {
    out[name] = createHash("sha256").update(await readFile(join(folder, name))).digest("hex");
  }
  return out;
}
