// The vehicle check-in log through the local service's dispatch (ticket
// "Vehicles, repair orders and the vehicle check-in log on SQLite"). Parity
// fixture for the web-era scripts/client-registry-test.ts: the registry became
// a generic log that never transmits, so its submission checks are gone, and
// its rental checks move with "Rentals and vehicle sales listings on SQLite".
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import presetFile from "../../../data/country-presets.json";
import { ARGON2_FLOOR } from "../../src/local/envelope";
import { createLocalService, type LocalService } from "../../src/local/service";
import { inspect, PASSPHRASE, tempFolder, changeSettings, versionOf } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const refused = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: any) => error,
  );

/** A business file of `country` with a garage, a customer and a plated customer vehicle. */
async function garage(country: string) {
  const path = join(await tempFolder(), "Test business.kleaf");
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.create(path, PASSPHRASE, { country, currency: "EUR" });
  onTestFinished(() => service.lock());
  await mutate(service, "locations.upsertLocation", { name: "Garage", type: "garage" });
  const customer = await mutate(service, "customers.upsertCustomer", {
    customerType: "individual",
    fullName: "Nikos",
    country: "GRC",
    customerSegment: "new",
    preferredContactMethod: "email",
    marketingConsent: false,
  });
  const vehicle = await mutate(service, "vehicles.upsertVehicle", {
    ownership: "customer",
    make: "VW",
    model: "Golf",
    licensePlate: "abx-1234",
    customerId: customer.publicId,
  });
  return { service, path, customerId: customer.publicId as string, vehicleId: vehicle.id as string };
}

const entries = (service: LocalService) => call(service, "checkInLog.listEntries") as Promise<any[]>;

describe("the automatic-entries setting", () => {
  it.each(Object.keys(presetFile.presets))("starts as the %s preset says: on for Greece only", async (country) => {
    const path = join(await tempFolder(), "Test business.kleaf");
    const service = createLocalService({ argon2: ARGON2_FLOOR });
    await service.create(path, PASSPHRASE, { country, currency: "EUR" });
    onTestFinished(() => service.lock());

    expect((await call(service, "settings.getSettings")).vehicleCheckInLog).toEqual({ autoEntries: country === "GR" });
  });

  it("the owner turns it on and off: only while it is on does a new repair order open an entry", async () => {
    const { service, vehicleId } = await garage("DE");
    await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status: "in_progress", items: [] });
    expect(await entries(service)).toEqual([]);

    const turnedOn = await changeSettings(service, "settings.updateCountrySettings", { vehicleCheckInLog: { autoEntries: true } });
    expect(turnedOn.vehicleCheckInLog).toEqual({ autoEntries: true });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status: "in_progress", items: [] });
    expect((await entries(service)).map((entry) => entry.relatedPublicId)).toEqual([order.id]);

    await changeSettings(service, "settings.updateCountrySettings", { vehicleCheckInLog: { autoEntries: false } });
    await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status: "in_progress", items: [] });
    expect(await entries(service)).toHaveLength(1);
  });
});

describe("the vehicle check-in log", () => {
  it("opens one entry when a repair order is created and closes it when the order is completed", async () => {
    const { service, customerId, vehicleId } = await garage("GR");

    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status: "in_progress", items: [] });
    let [entry] = await entries(service);
    expect(entry).toMatchObject({
      vehiclePlate: "ABX-1234",
      vehiclePublicId: vehicleId,
      customerPublicId: customerId,
      entryType: "service",
      relatedEntityType: "repair_order",
      relatedPublicId: order.id,
      checkedOutAt: null,
    });
    expect(entry.id).toMatch(/^VCI-/);

    await mutate(service, "repairOrders.upsertRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id), vehicleId, status: "in_progress", notes: "Waiting for parts", items: [] });
    expect(await entries(service)).toHaveLength(1);

    await mutate(service, "repairOrders.completeRepairOrder", { id: order.id, expectedVersion: await versionOf(service, "repairOrders.getRepairOrder", order.id) });
    [entry] = await entries(service);
    expect(entry.checkedOutAt).toEqual(expect.any(Number));
    expect(await entries(service)).toHaveLength(1);
  });

  it("keeps a deleted repair order's entry: the log is a register, only undoing the order's creation removes it", async () => {
    const { service, vehicleId } = await garage("GR");
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId, status: "in_progress", items: [] });
    await mutate(service, "repairOrders.deleteRepairOrder", { id: order.id });
    expect(await entries(service)).toMatchObject([{ relatedPublicId: order.id }]);
  });

  it("opens an entry for the repair order an appointment converts into", async () => {
    const { service, vehicleId } = await garage("GR");
    const appointment = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      vehicleId,
      scheduledStart: "2030-05-01T09:00",
      status: "scheduled",
      appointmentType: "service",
    });
    expect(await entries(service)).toEqual([]);

    const { repairOrderPublicId } = await mutate(service, "serviceAppointments.convertAppointmentToRepairOrder", { id: appointment.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id) });
    expect(await entries(service)).toMatchObject([{ relatedEntityType: "repair_order", relatedPublicId: repairOrderPublicId, checkedOutAt: null }]);
  });

  it("adds, closes and deletes a walk-in by hand, replaying a repeated client mutation id", async () => {
    const { service } = await garage("GR");

    const args = { vehiclePlate: "zzz-9999", entryType: "wash", notes: "walk-in", clientMutationId: crypto.randomUUID() };
    const walkIn = await call(service, "checkInLog.addEntry", args);
    expect(walkIn).toMatchObject({ vehiclePlate: "ZZZ-9999", entryType: "wash", notes: "walk-in", checkedOutAt: null, relatedPublicId: null });
    expect(await call(service, "checkInLog.addEntry", args)).toEqual(walkIn);
    expect(await entries(service)).toHaveLength(1);

    const closed = await mutate(service, "checkInLog.closeEntry", { id: walkIn.id, expectedVersion: await versionOf(service, "checkInLog.listEntries", walkIn.id) });
    expect(closed.checkedOutAt).toEqual(expect.any(Number));
    expect((await mutate(service, "checkInLog.closeEntry", { id: walkIn.id, expectedVersion: await versionOf(service, "checkInLog.listEntries", walkIn.id) })).checkedOutAt).toBe(closed.checkedOutAt);

    expect(await mutate(service, "checkInLog.deleteEntry", { id: walkIn.id })).toEqual({ success: true });
    expect(await entries(service)).toEqual([]);
    // A deleted record can't be changed: the conflict every module gives.
    expect((await refused(mutate(service, "checkInLog.closeEntry", { id: walkIn.id, expectedVersion: closed.version }))).code).toBe("VERSION_CONFLICT");
  });

  it("transmits nothing: no submit action and no transmission fields", async () => {
    const { service, path } = await garage("GR");
    const walkIn = await mutate(service, "checkInLog.addEntry", { vehiclePlate: "TMP-0001", entryType: "parking" });

    for (const name of ["checkInLog.submitEntry", "clientRegistry.submitEntry"]) {
      expect((await refused(call(service, name, { id: walkIn.id, clientMutationId: crypto.randomUUID() }))).code).toBe("RPC_NOT_FOUND");
    }
    const columns = (await inspect(path)).all("SELECT name FROM pragma_table_info('vehicle_check_ins')").map((column) => column.name);
    expect(columns.filter((name: string) => /dcl|transmi|submit|invoice/.test(name))).toEqual([]);
    expect(Object.keys(walkIn).filter((key) => /dcl|transmi|submit|invoice/i.test(key))).toEqual([]);
  });
});
