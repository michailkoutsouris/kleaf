import { describe, expect, it } from "vitest";

import { calendarSchemas } from "../src/validation/calendar";
import { catalogSchemas } from "../src/validation/catalog";
import { locationsSchemas } from "../src/validation/locations";
import { personnelSchemas } from "../src/validation/personnel";
import { vehiclesSchemas } from "../src/validation/vehicles";

const mutationCases = [
  [calendarSchemas, "calendar.upsertCalendarEvent", {
    clientMutationId: "calendar-upsert",
    title: "Event",
    startAt: "2026-07-15T10:00:00.000Z",
  }],
  [calendarSchemas, "calendar.deleteCalendarEvent", {
    clientMutationId: "calendar-delete",
    id: "CAL-1",
  }],
  [catalogSchemas, "catalog.upsertCatalogItem", {
    clientMutationId: "catalog-upsert",
    customName: "Service",
    templateId: "PST-1",
  }],
  [catalogSchemas, "catalog.deleteCatalogItem", {
    clientMutationId: "catalog-delete",
    id: "PSV-1",
  }],
  [locationsSchemas, "locations.upsertLocation", {
    clientMutationId: "location-upsert",
    name: "Main garage",
  }],
  [locationsSchemas, "locations.deleteLocation", {
    clientMutationId: "location-delete",
    id: "LOC-1",
  }],
  [personnelSchemas, "personnel.upsertPersonnel", {
    clientMutationId: "personnel-upsert",
    firstName: "Alex",
    lastName: "Smith",
    officialTitleUri: "urn:occupation:mechanic",
    officialTitleCode: "MECH",
    officialTitleLabelEn: "Mechanic",
    officialTitleLabelEl: "Μηχανικός",
    iscoCode: "7231",
    employmentType: "full_time",
    employmentStatus: "active",
  }],
  [personnelSchemas, "personnel.deletePersonnel", {
    clientMutationId: "personnel-delete",
    id: "PER-1",
  }],
  [vehiclesSchemas, "vehicles.upsertVehicle", {
    clientMutationId: "vehicle-upsert",
    make: "Toyota",
    model: "Corolla",
  }],
  [vehiclesSchemas, "vehicles.deleteVehicle", {
    clientMutationId: "vehicle-delete",
    id: "VEH-1",
  }],
  [vehiclesSchemas, "vehicles.updateVehicleMileage", {
    clientMutationId: "vehicle-mileage",
    id: "VEH-1",
    mileage: 42_000,
  }],
] as const;

describe("core route optimistic-concurrency compatibility", () => {
  it.each(mutationCases)("accepts optional expectedVersion for %s", (schemas, operation, args) => {
    const schema = schemas[operation];
    expect(schema).toBeDefined();
    expect(schema.safeParse(args).success).toBe(true);
    expect(schema.safeParse({ ...args, expectedVersion: 7 }).success).toBe(true);
  });

  it.each(mutationCases)("rejects invalid expectedVersion for %s", (schemas, operation, args) => {
    const schema = schemas[operation];
    expect(schema.safeParse({ ...args, expectedVersion: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...args, expectedVersion: 1.5 }).success).toBe(false);
  });
});
