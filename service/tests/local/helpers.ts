import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { openConnection } from "../../src/local/database";
import { ARGON2_FLOOR, parseEnvelope, unwrapWithPassphrase } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService } from "../../src/local/service";
import type { CountrySetup } from "../../src/local/business-settings";

export const PASSPHRASE = "correct horse battery staple";

export type ServiceOptions = Parameters<typeof createLocalService>[0];

/** A temp folder removed when the test ends. */
export async function tempFolder() {
  const dir = await mkdtemp(join(tmpdir(), "kleaf-test-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** The setup a test business file takes unless it names one: Other (no country rules, no taxes) in euros. */
export const SETUP: CountrySetup = { country: "OTHER", currency: "EUR" };

/**
 * A fresh, unlocked business file in a temp folder, set up for `setup`'s
 * business country. The passphrase slot uses the RFC 9106 floor instead of
 * a calibrated cost, so each test stays fast.
 */
export async function freshBusinessFile(options: ServiceOptions = {}, setup: CountrySetup = SETUP) {
  const path = join(await tempFolder(), "Test business.kleaf");
  const service = createLocalService({ argon2: ARGON2_FLOOR, ...options });
  const { recoveryKey } = await service.create(path, PASSPHRASE, setup);
  onTestFinished(() => service.lock());
  return { service, path, recoveryKey };
}

/**
 * A second connection to a business file for raw SQL, like the old handler
 * scripts' own Postgres pool: read-only for assertions, or `writable` to seed
 * rows for modules whose handlers are not ported yet. It unwraps the data key
 * with the test passphrase, exactly as the service does.
 */
export async function inspect(path: string, { writable = false } = {}) {
  const envelope = parseEnvelope(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
  const dataKey = await unwrapWithPassphrase(envelope, PASSPHRASE);
  const conn = openConnection(join(path, BUSINESS_FILE.database), dataKey, { readOnly: !writable });
  onTestFinished(() => conn.raw.close());
  return {
    /** Drizzle on the same connection, for calling exported helpers that take a database. */
    db: conn.db,
    all: (sql: string, ...params: unknown[]) => conn.raw.prepare(sql).all(...params) as any[],
    run: (sql: string, ...params: unknown[]) => conn.raw.prepare(sql).run(...params),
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
