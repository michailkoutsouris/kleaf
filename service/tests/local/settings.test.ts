// The business file's general, payment and procurement settings through the
// local service's dispatch. One settings row per business file, created with it
// (tests/local/business-time-zone.test.ts covers its time zone); the booking
// settings move with the internal schedule.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile, inspect, changeSettings } from "./helpers";

// Fabricated payment details; the IBAN passes the mod-97 check.
const PAYMENT = { iban: "GR16 0110 1250 0000 0001 2300 695", beneficiary: "Example Workshop Ltd", bic: "ethngraa" };

describe("business file settings", () => {
  it("start at their defaults, so a new business file works before any is saved", async () => {
    const { service } = await freshBusinessFile();

    // The business currency is setup's (currency-never-mixed.test.ts).
    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 100,
      currency: "EUR",
      payment: { iban: null, beneficiary: null, bic: null },
      procurement: { poApprovalThreshold: null },
      version: 1,
    });
  });

  it("save general, payment and procurement settings through dispatch and read them back", async () => {
    const { service, path } = await freshBusinessFile();

    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 150.555, currency: "gbp" });
    await changeSettings(service, "settings.updatePaymentSettings", PAYMENT, "mcp:Test agent");
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 500 });

    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 150.56,
      currency: "GBP",
      payment: { iban: "GR1601101250000000012300695", beneficiary: "Example Workshop Ltd", bic: "ETHNGRAA" },
      procurement: { poApprovalThreshold: 500 },
      version: 4,
    });
    const db = await inspect(path);
    // Kept in data like every other section.
    expect(db.all("SELECT json_extract(data, '$.general') AS general FROM settings")).toEqual([
      { general: JSON.stringify({ baseRegisterAmount: 150.56, currency: "GBP" }) },
    ]);
    // No stored label: History names the kind in the window's language.
    expect(db.all("SELECT action, entity_type, entity_label, change_source FROM activity_log ORDER BY rowid")).toEqual([
      { action: "update", entity_type: "settings", entity_label: null, change_source: "desktop" },
      { action: "update", entity_type: "settings", entity_label: null, change_source: "mcp:Test agent" },
      { action: "update", entity_type: "settings", entity_label: null, change_source: "desktop" },
    ]);
  });

  it("replay a repeated client mutation id without a second write, and refuse a stale version or none", async () => {
    const { service, path } = await freshBusinessFile();
    for (const [name, args] of [
      ["settings.updateSettings", { baseRegisterAmount: 200, currency: "EUR" }],
      ["settings.updatePaymentSettings", PAYMENT],
      ["settings.updateProcurementSettings", { poApprovalThreshold: 1000 }],
    ] as const) {
      const { version } = await call(service, "settings.getSettings");
      const first = await mutate(service, name, { ...args, expectedVersion: version, clientMutationId: `${name}-1` });
      expect(await mutate(service, name, { ...args, expectedVersion: version, clientMutationId: `${name}-1` }), name).toEqual(first);
    }
    const db = await inspect(path);
    expect(db.all("SELECT version FROM settings")).toEqual([{ version: 4 }]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 3 }]);

    await expect(
      changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 1, currency: "EUR", expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT", details: { expectedVersion: 1, currentVersion: 4 } });
    await expect(
      changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 1, currency: "EUR", expectedVersion: 5 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(
      changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 1, expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(
      mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 1 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT", details: { expectedVersion: null, currentVersion: 4 } });
    expect(await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 300, currency: "EUR", expectedVersion: 4 })).toMatchObject({
      baseRegisterAmount: 300,
      version: 5,
    });
    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 300,
      procurement: { poApprovalThreshold: 1000 },
    });
  });

  it("are independent sections: saves of different sections from the same old version both apply, the same section conflicts", async () => {
    const { service } = await freshBusinessFile();
    const { version } = await call(service, "settings.getSettings");

    // Two windows read version 1; each saves a different section.
    await mutate(service, "settings.updatePaymentSettings", { ...PAYMENT, expectedVersion: version });
    await mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 750, expectedVersion: version });
    await mutate(service, "settings.updateScheduleSettings", { slotMinutes: 15, expectedVersion: version });
    await mutate(service, "settings.updateSettings", { baseRegisterAmount: 80, currency: "EUR", expectedVersion: version });
    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 80,
      payment: { beneficiary: "Example Workshop Ltd" },
      procurement: { poApprovalThreshold: 750 },
      schedule: { slotMinutes: 15 },
      version: 5,
    });

    // A save of a section that changed after the version the window read is refused.
    await expect(
      mutate(service, "settings.updatePaymentSettings", { ...PAYMENT, beneficiary: "Stale Ltd", expectedVersion: version }),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT", details: { expectedVersion: 1, currentVersion: 5 } });
    await expect(
      mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 1, expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await call(service, "settings.getSettings")).payment.beneficiary).toBe("Example Workshop Ltd");
  });

  it("count an undone settings change as a change to what it put back", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updatePaymentSettings", PAYMENT);
    const { version: read } = await call(service, "settings.getSettings");
    const [entry] = (await call(service, "activity.list")).entries as Array<{ id: string }>;
    await mutate(service, "activity.reverse", { id: entry.id });

    // The window still shows the payment details the undo took away.
    await expect(
      mutate(service, "settings.updatePaymentSettings", { ...PAYMENT, beneficiary: "Renamed Ltd", expectedVersion: read }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await mutate(service, "settings.updateProcurementSettings", { poApprovalThreshold: 5, expectedVersion: read });
    expect(await call(service, "settings.getSettings")).toMatchObject({
      payment: { iban: null },
      procurement: { poApprovalThreshold: 5 },
    });
  });

  it("undo one section's change and keep a later change to another section", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updatePaymentSettings", PAYMENT);
    const [entry] = (await call(service, "activity.list")).entries as Array<{ id: string }>;
    await changeSettings(service, "settings.updateProcurementSettings", { poApprovalThreshold: 900 });
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 40, currency: "EUR" });
    await mutate(service, "activity.reverse", { id: entry.id });

    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 40,
      payment: { iban: null },
      procurement: { poApprovalThreshold: 900 },
      version: 5,
    });
  });

  it("refuse an invalid IBAN or one without a beneficiary, and clear the payment details with an empty IBAN", async () => {
    const { service } = await freshBusinessFile();
    await expect(
      changeSettings(service, "settings.updatePaymentSettings", { ...PAYMENT, iban: "GR16 0110 1250 0000 0001 2300 696" }),
    ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR", message: expect.stringContaining("Invalid IBAN") });
    await expect(changeSettings(service, "settings.updatePaymentSettings", { ...PAYMENT, beneficiary: " " })).rejects.toMatchObject({
      status: 400,
      message: "Beneficiary name is required with an IBAN",
    });
    expect((await call(service, "settings.getSettings")).version).toBe(1);

    await changeSettings(service, "settings.updatePaymentSettings", PAYMENT);
    await changeSettings(service, "settings.updatePaymentSettings", { iban: "", beneficiary: "Kept?" });
    expect((await call(service, "settings.getSettings")).payment).toEqual({ iban: null, beneficiary: null, bic: null });
  });

  it("follow the business country for the document format until one is chosen, and refuse one not offered", async () => {
    const { service } = await freshBusinessFile();
    expect((await call(service, "settings.getSettings")).documentFormat).toBeNull();

    await changeSettings(service, "settings.updateDocumentFormat", { documentFormat: "de-AT" });
    expect((await call(service, "settings.getSettings")).documentFormat).toBe("de-AT");
    await expect(changeSettings(service, "settings.updateDocumentFormat", { documentFormat: "en-US" })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
  });
});

// The settings row is a singleton, so undoing an update restores its fields.
describe("undoing a settings change from History", () => {
  it("restores the previous values and records the undo with its change source", async () => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 100, currency: "EUR" });
    await changeSettings(service, "settings.updateSettings", { baseRegisterAmount: 250, currency: "EUR" });
    await changeSettings(service, "settings.updatePaymentSettings", PAYMENT);
    await changeSettings(service, "settings.updatePaymentSettings", { ...PAYMENT, beneficiary: "Renamed Ltd" });
    const entries = ((await call(service, "activity.list")).entries as Array<{ id: string; entityType: string; reversible: boolean }>)
      .slice()
      .reverse();
    expect(entries.map((e) => [e.entityType, e.reversible])).toEqual(Array(4).fill(["settings", true]));

    expect(await mutate(service, "activity.reverse", { id: entries[1].id }, "mcp:Test agent")).toEqual({ reversed: true });
    expect(await mutate(service, "activity.reverse", { id: entries[3].id })).toEqual({ reversed: true });

    expect(await call(service, "settings.getSettings")).toMatchObject({
      baseRegisterAmount: 100,
      payment: { beneficiary: "Example Workshop Ltd" },
    });
    const db = await inspect(path);
    expect(db.all("SELECT json_extract(data, '$.general.baseRegisterAmount') AS amount FROM settings")).toEqual([{ amount: 100 }]);
    expect(db.all("SELECT change_source FROM activity_log WHERE action = 'reverse' ORDER BY rowid")).toEqual([
      { change_source: "mcp:Test agent" },
      { change_source: "desktop" },
    ]);
  });
});
