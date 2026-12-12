import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService } from "../../src/local/service";
import { PASSPHRASE, SETUP, tempFolder, saveCustomer, customerNames } from "./helpers";


describe("several business files", () => {
  it("each hold only their own records, and reopening the first shows its records again", async () => {
    const folder = await tempFolder();
    const first = join(folder, "First business.kleaf");
    const second = join(folder, "Second business.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR });
    onTestFinished(async () => void (await service.lock()));

    await service.create(first, PASSPHRASE, SETUP);
    await saveCustomer(service, "Only In First");

    await service.create(second, PASSPHRASE, SETUP);
    expect(service.status().path).toBe(second);
    expect(await customerNames(service)).toEqual([]);
    await saveCustomer(service, "Only In Second");

    await service.open(first);
    expect(service.status()).toMatchObject({ path: first, locked: true });
    await service.unlock({ passphrase: PASSPHRASE });
    expect(await customerNames(service)).toEqual(["Only In First"]);

    await service.open(second);
    await service.unlock({ passphrase: PASSPHRASE });
    expect(await customerNames(service)).toEqual(["Only In Second"]);
  });
});
