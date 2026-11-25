// Currency never mixed (spec, Seam 1). A business file has one business
// currency, an ISO 4217 code in its settings, and nothing the local service
// saves invents another one. The report builder's case (documents in two
// currencies get one total each) joins this suite with "Report builder on
// SQLite", and the accountant totals with "Accountant CSV export: separators,
// currencies and recorded fiscal documents".
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, PASSPHRASE } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const currencyOf = async (service: LocalService) => (await call(service, "settings.getSettings")).currency;

describe("the business currency", () => {
  it("is not chosen on a new business file, and saving other settings never invents one", async () => {
    const { service, path } = await freshBusinessFile();
    expect(await currencyOf(service)).toBeNull();

    await mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });

    expect(await currencyOf(service)).toBeNull();
    expect((await inspect(path)).all("SELECT currency FROM settings")).toEqual([{ currency: null }]);
  });

  it("is one ISO 4217 code, changed through dispatch and kept across lock and unlock", async () => {
    const { service, path } = await freshBusinessFile();

    expect(await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "gbp" })).toMatchObject({
      currency: "GBP",
    });
    await service.lock();
    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });

    expect(await currencyOf(service)).toBe("GBP");
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "SEK" });
    expect(await currencyOf(service)).toBe("SEK");
  });

  it.each(["XYZ", "EURO", "€", ""])("refuses %j and keeps the stored currency", async (currency) => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "PLN" });

    await expect(mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(await currencyOf(service)).toBe("PLN");
  });

  it("stays as it is when the general settings are saved without one", async () => {
    const { service } = await freshBusinessFile();
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "HUF" });

    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 250 });

    expect(await call(service, "settings.getSettings")).toMatchObject({ baseRegisterAmount: 250, currency: "HUF" });
  });
});

// Cases whose module is not on the local service yet (#1, Seam 1): they join this
// suite with the ticket that ports the module.
describe("totals never mix currencies", () => {
  it.todo("report builder: documents stored in two currencies get one total per currency (Report builder on SQLite, #37)");
  it.todo("accountant export: totals are per currency (Accountant CSV export: separators, currencies and recorded fiscal documents, #48)");
});
