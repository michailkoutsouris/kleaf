import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService } from "../../src/local/service";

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
