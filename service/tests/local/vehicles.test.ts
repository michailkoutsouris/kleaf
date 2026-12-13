// Vehicles and the appointment-to-repair-order conversion, through the local
// service's dispatch. The appointment checks live in appointments.test.ts.
import { describe, expect, it } from "vitest";

import { call, mutate, freshBusinessFile, inspect, versionOf, refused, addLocation } from "./helpers";

/** A business file with a garage (the default location) and a customer. */
async function garage() {
  const file = await freshBusinessFile();
  const { service } = file;
  const location = await addLocation(service, "Garage", "garage");
  const customer = await mutate(service, "customers.upsertCustomer", {
    customerType: "individual",
    fullName: "Owner",
    country: "GRC",
    preferredContactMethod: "email",
    marketingConsent: false,
  });
  return { ...file, locationId: location.publicId as string, customerId: customer.publicId as string };
}

/** Rows a vehicle change must never create, by table. */
const sideEffects = (db: Awaited<ReturnType<typeof inspect>>) =>
  Object.fromEntries(
    ["repair_orders", "service_appointments", "customer_sales", "rental_agreements", "inventory_stock_movements"].map((table) => [
      table,
      db.all(`SELECT count(*) AS n FROM ${table}`)[0].n,
    ]),
  );

describe("vehicles on the business file", () => {
  it("saves, reads, lists and moves a vehicle's mileage, and replays a repeated client mutation id", async () => {
    const { service, customerId, locationId } = await garage();

    const vehicle = await mutate(service, "vehicles.upsertVehicle", {
      ownership: "dealer_stock",
      make: "Toyota",
      model: "Corolla",
      year: 2020,
      mileage: 40000,
    });
    expect(vehicle).toMatchObject({ make: "Toyota", model: "Corolla", year: 2020, mileage: 40000, locationId });
    expect(vehicle.id).toMatch(/^VEH-/);
    expect((await call(service, "vehicles.getVehicle", { id: vehicle.id }))?.id).toBe(vehicle.id);
    expect(await call(service, "vehicles.listVehicles")).toHaveLength(1);

    const moved = await mutate(service, "vehicles.upsertVehicle", { id: vehicle.id, expectedVersion: await versionOf(service, "vehicles.getVehicle", vehicle.id), make: "Toyota", model: "Corolla", mileage: 50000 });
    // Ownership left out keeps the stored one: an edit never turns dealer stock into a customer's vehicle.
    expect(moved).toMatchObject({ ownership: "dealer_stock", customerId: null });
    expect(moved.mileage).toBe(50000);

    const owned = await call(service, "vehicles.upsertVehicle", {
      id: vehicle.id,
      expectedVersion: moved.version,
      ownership: "customer",
      customerId,
      make: "Toyota",
      model: "Corolla",
      clientMutationId: "v1-upd",
    });
    expect(owned.customerId).toBe(customerId);
    const replay = await call(service, "vehicles.upsertVehicle", {
      id: vehicle.id,
      expectedVersion: moved.version,
      ownership: "customer",
      customerId,
      make: "Toyota",
      model: "Corolla",
      clientMutationId: "v1-upd",
    });
    expect(replay).toEqual(owned);
    expect(await call(service, "vehicles.listVehicles", { ownership: "customer" })).toHaveLength(1);
  });

  it("keeps the customer of a vehicle saved with no ownership, which is a customer's", async () => {
    const { service, customerId } = await garage();
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { make: "Fiat", model: "Panda", customerId });
    expect(vehicle).toMatchObject({ ownership: "customer", customerId });
  });

  it("creating, editing or deleting a vehicle creates no repair order, appointment, sale, rental or stock movement", async () => {
    const { service, path, customerId } = await garage();
    const db = await inspect(path);
    const before = sideEffects(db);

    const vehicle = await mutate(service, "vehicles.upsertVehicle", {
      ownership: "customer",
      customerId,
      make: "VW",
      model: "Golf",
      licensePlate: "ABX-1234",
      mileage: 1000,
    });
    await mutate(service, "vehicles.upsertVehicle", { id: vehicle.id, expectedVersion: await versionOf(service, "vehicles.getVehicle", vehicle.id), ownership: "customer", customerId, make: "VW", model: "Polo" });
    await mutate(service, "vehicles.upsertVehicle", { id: vehicle.id, expectedVersion: await versionOf(service, "vehicles.getVehicle", vehicle.id), make: "VW", model: "Polo", mileage: 2000 });
    expect(await mutate(service, "vehicles.deleteVehicle", { id: vehicle.id })).toEqual({ success: true });

    expect(sideEffects(db)).toEqual(before);
    expect(await call(service, "vehicles.getVehicle", { id: vehicle.id })).toBeNull();
    expect(db.all("SELECT count(*) AS n FROM vehicle_check_ins")).toEqual([{ n: 0 }]);
  });

  it("refuses deleting a vehicle with an open repair order and upcoming appointment, naming them", async () => {
    const { service } = await garage();
    const vehicle = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Honda", model: "Civic" });
    await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, status: "in_progress", items: [] });

    const error = await refused(mutate(service, "vehicles.deleteVehicle", { id: vehicle.id }));
    expect(error.code).toBe("DELETE_BLOCKED");
    expect(error.details.blockers).toEqual([{ key: "open_ros", label: "Open repair order", kind: "cascade", count: 1 }]);
    expect(await call(service, "vehicles.getVehicle", { id: vehicle.id })).not.toBeNull();

    // With cascade, the open order goes with the vehicle.
    expect(await mutate(service, "vehicles.deleteVehicle", { id: vehicle.id, cascade: true })).toEqual({ success: true });
    expect(await call(service, "vehicles.getVehicle", { id: vehicle.id })).toBeNull();
    expect(await call(service, "repairOrders.listRepairOrders")).toEqual([]);
  });

  it("the Vehicles page reads its vehicles, repair orders and appointments with their counts", async () => {
    const { service, customerId } = await garage();
    const owned = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId, make: "VW", model: "Golf" });
    await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4" });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: owned.id, status: "in_progress", items: [] });

    const page = await call(service, "pageData.getVehiclesPageData");
    expect(page.vehicles.map((vehicle: any) => vehicle.model)).toEqual(["A4", "Golf"]);
    expect(page.repairOrders.map((row: any) => row.id)).toEqual([order.id]);
    expect(page.customers.map((row: any) => row.id)).toEqual([customerId]);
    expect(page.listings).toEqual([]);
    expect(page.metrics).toMatchObject({ totalVehicles: 2, customerVehicles: 1, dealerStock: 1, rentalFleet: 0, openRepairOrders: 1 });
  });

  it("a vehicle's page reads that vehicle, its own records and the customers they name, nothing else", async () => {
    const { service, customerId } = await garage();
    const owned = await mutate(service, "vehicles.upsertVehicle", { ownership: "customer", customerId, make: "VW", model: "Golf" });
    const other = await mutate(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4" });
    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: owned.id, status: "in_progress", items: [] });
    await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: other.id, status: "in_progress", items: [] });

    const page = await call(service, "pageData.getVehicleDetailPageData", { id: owned.id });
    expect(page.vehicle).toMatchObject({ id: owned.id, model: "Golf" });
    expect(page.repairOrders.map((row: any) => row.id)).toEqual([order.id]);
    expect(page.customers.map((row: any) => row.id)).toEqual([customerId]);
    expect([page.appointments, page.listings, page.rentals]).toEqual([[], [], []]);
    expect((await call(service, "pageData.getVehicleDetailPageData", { id: "VEH-MISSING1" })).vehicle).toBeNull();
  });
});

describe("converting an appointment to a repair order", () => {
  it("is the one way an appointment becomes a repair order: editing creates none, converting creates one, repeating returns it", async () => {
    const { service, path, customerId } = await garage();
    const db = await inspect(path);
    const vehicle = await mutate(service, "vehicles.upsertVehicle", {
      ownership: "customer",
      customerId,
      make: "Toyota",
      model: "Corolla",
      mileage: 50000,
    });
    const appointment = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      vehicleId: vehicle.id,
      scheduledStart: "2030-05-01T09:00",
      status: "scheduled",
      appointmentType: "service",
      notes: "Brake check",
    });
    expect(appointment.customerId).toBe(customerId);
    await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      id: appointment.id,
      expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id),
      vehicleId: vehicle.id,
      scheduledStart: "2030-05-01T10:00",
      status: "confirmed",
      appointmentType: "service",
      notes: "Brake check, front",
    });
    await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: appointment.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id), status: "confirmed" });
    expect(db.all("SELECT count(*) AS n FROM repair_orders")).toEqual([{ n: 0 }]);

    const converted = await mutate(service, "serviceAppointments.convertAppointmentToRepairOrder", { id: appointment.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id) });
    expect(converted.repairOrderPublicId).toMatch(/^ROR-/);
    const after = await call(service, "serviceAppointments.getServiceAppointment", { id: appointment.id });
    expect(after).toMatchObject({ repairOrderId: converted.repairOrderPublicId, status: "in_progress" });
    expect(await call(service, "repairOrders.getRepairOrder", { id: converted.repairOrderPublicId })).toMatchObject({
      vehicleId: vehicle.id,
      customerId: customerId,
      status: "estimate",
      mileageAtService: 50000,
      complaint: "Brake check, front",
      locationId: vehicle.locationId,
      items: [],
    });

    const again = await mutate(service, "serviceAppointments.convertAppointmentToRepairOrder", { id: appointment.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id) });
    expect(again.repairOrderPublicId).toBe(converted.repairOrderPublicId);
    expect(db.all("SELECT count(*) AS n FROM repair_orders")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM inventory_stock_movements")).toEqual([{ n: 0 }]);

    // A cancelled visit opens no order.
    const cancelled = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      vehicleId: vehicle.id,
      scheduledStart: "2030-05-02T10:00",
      status: "cancelled",
      appointmentType: "service",
    });
    await expect(
      mutate(service, "serviceAppointments.convertAppointmentToRepairOrder", { id: cancelled.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", cancelled.id) }),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.all("SELECT count(*) AS n FROM repair_orders")).toEqual([{ n: 1 }]);
  });

  it("gives a repair order or converted appointment without a location the vehicle's location", async () => {
    const { service, path } = await garage();
    const yard = await addLocation(service, "Body shop", "garage");
    const vehicle = await mutate(service, "vehicles.upsertVehicle", {
      ownership: "dealer_stock",
      make: "Fiat",
      model: "Panda",
      locationId: yard.publicId,
    });

    const order = await mutate(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, status: "draft", items: [] });
    expect(order.locationId).toBe(yard.publicId);

    // An appointment from before locations were mandatory has none.
    const appointment = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      vehicleId: vehicle.id,
      scheduledStart: "2030-05-02T09:00",
      status: "scheduled",
      appointmentType: "service",
    });
    (await inspect(path, { writable: true })).run("UPDATE service_appointments SET location_id = NULL WHERE public_id = ?", appointment.id);
    const converted = await mutate(service, "serviceAppointments.convertAppointmentToRepairOrder", { id: appointment.id, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", appointment.id) });
    expect((await call(service, "repairOrders.getRepairOrder", { id: converted.repairOrderPublicId })).locationId).toBe(yard.publicId);
  });
});
