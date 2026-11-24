import { describe, expect, it } from "vitest";

import { freshBusinessFile, PASSPHRASE } from "./helpers";

const listCustomers = { name: "customers.listCustomers", args: {} };

describe("business file lifecycle", () => {
  it("creates a business file, locks it and unlocks it with the passphrase", async () => {
    const { service } = await freshBusinessFile();
    expect(service.status().locked).toBe(false);
    expect(await service.dispatch(listCustomers.name, listCustomers.args, "desktop")).toEqual([]);

    await service.lock();
    expect(service.status().locked).toBe(true);

    await service.unlock({ passphrase: PASSPHRASE });
    expect(service.status().locked).toBe(false);
    expect(await service.dispatch(listCustomers.name, listCustomers.args, "desktop")).toEqual([]);
  });
});
