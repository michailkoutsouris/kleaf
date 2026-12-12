// Staff members on the business file, through the local service's dispatch.
// The official job title is optional.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { addDays } from "../../../src/shared/business-dates";
import { call, freshBusinessFile, inspect, refused, versionOf, addLocation } from "./helpers";


const saveStaff = (service: LocalService, args: Record<string, unknown>) =>
  call(service, "personnel.upsertPersonnel", {
    firstName: "Nikos",
    lastName: "Mastoras",
    employmentType: "full_time",
    employmentStatus: "active",
    clientMutationId: crypto.randomUUID(),
    ...args,
  });

// A title is stored by its ESCO code; the rest is read from the dataset.
const JOB_TITLE = {
  officialTitleUri: "http://data.europa.eu/esco/occupation/4ad4024e-d1d3-4dea-b6d1-2c7948111dce",
  officialTitleCode: "7231.10",
  officialTitleLabelEn: "vehicle technician",
  officialTitleLabelEl: "τεχνικός οχημάτων",
  iscoCode: "7231",
  iscoGroup: "Motor vehicle mechanics and repairers",
};

describe("staff members", () => {
  it("save and reload without a job title", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");

    const saved = await saveStaff(service, {});

    expect(saved.publicId).toMatch(/^PER-/);
    // The window reads this row as it is: the publicId is its id, the lists are never null.
    expect(saved).toMatchObject({
      id: saved.publicId,
      bookableServiceIds: [],
      bookableServiceOverrides: {},
      fullName: "Nikos Mastoras",
      officialTitleUri: null,
      officialTitleCode: null,
      officialTitleLabelEn: null,
      officialTitleLabelEl: null,
      iscoCode: null,
      iscoGroup: null,
    });
    expect(await call(service, "personnel.listPersonnel")).toEqual([saved]);
  });

  it("store a job title as its ESCO code and read its labels from the dataset", async () => {
    const { service, path } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");

    const titled = await saveStaff(service, { officialTitleCode: "7231.10" });
    expect(titled).toMatchObject(JOB_TITLE);
    const list = await call(service, "personnel.listPersonnel");
    expect(list.find((p: any) => p.publicId === titled.publicId)).toMatchObject(JOB_TITLE);
    // Only the code is stored: no label in one language to drift from it.
    const columns = (await inspect(path)).all("SELECT name FROM pragma_table_info('personnel')");
    expect(columns.map((c) => c.name as string).filter((name) => /title|isco/.test(name))).toEqual(["official_title_code"]);

    // A code the dataset does not have is refused.
    expect((await refused(saveStaff(service, { firstName: "Eleni", officialTitleCode: "9999.99" }))).message).toMatch("Official title must come from ESCO");

    // Saving the staff member again without a title removes it.
    const untitled = await saveStaff(service, { id: titled.publicId, expectedVersion: await versionOf(service, "personnel.listPersonnel", titled.publicId) });
    expect(untitled).toMatchObject({ publicId: titled.publicId, officialTitleCode: null, officialTitleUri: null, officialTitleLabelEn: null, iscoCode: null });
  });

  it("keep working hours, bookable services and per-service overrides unchanged", async () => {
    const { service, path } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const schedule = {
      workingHours: {
        "1": { open: true, from: "09:00", to: "17:00", breakFrom: "13:00", breakTo: "13:30" },
        "6": { open: false, from: "10:00", to: "14:00", breakFrom: null, breakTo: null },
        "7": { open: true, from: "08:00", to: "12:00" },
      },
      bookableServiceIds: ["PSV-AAAABBBB", "PSV-CCCCDDDD"],
      bookableServiceOverrides: {
        "PSV-AAAABBBB": { durationMinutes: 45, price: 32.5 },
        "PSV-CCCCDDDD": { durationMinutes: null, price: null },
      },
      hourlyRate: 12.75,
      calendarColor: "#7c3aed",
    };

    const saved = await saveStaff(service, schedule);
    expect(saved).toMatchObject(schedule);
    expect((await call(service, "personnel.listPersonnel"))[0]).toMatchObject(schedule);

    // An edit that changes something else leaves them as they were.
    const edited = await saveStaff(service, { ...schedule, id: saved.publicId, expectedVersion: await versionOf(service, "personnel.listPersonnel", saved.publicId), department: "Workshop" });
    expect(edited).toMatchObject({ ...schedule, department: "Workshop", version: 2 });

    // Stored as JSON text in the business file.
    const db = await inspect(path);
    const [row] = db.all("SELECT working_hours, bookable_service_ids, bookable_service_overrides FROM personnel");
    expect(JSON.parse(row.working_hours)).toEqual(schedule.workingHours);
    expect(JSON.parse(row.bookable_service_ids)).toEqual(schedule.bookableServiceIds);
    expect(JSON.parse(row.bookable_service_overrides)).toEqual(schedule.bookableServiceOverrides);

    // A week is keyed by ISO weekday: a "0" day or a time that is no time is refused.
    expect(await refused(saveStaff(service, { workingHours: { "0": { open: true, from: "08:00", to: "12:00" } } }))).toMatchObject({ status: 400 });
    expect(await refused(saveStaff(service, { workingHours: { "1": { open: true, from: "8am", to: "12:00" } } }))).toMatchObject({ status: 400 });
  });
});

describe("a staff member's location", () => {
  it("is the default location when none is given, and an explicit one wins", async () => {
    const { service } = await freshBusinessFile();
    await expect(saveStaff(service, {})).rejects.toMatchObject({ status: 400, message: "Location is required" });

    const workshop = await addLocation(service, "Central Workshop", "garage");
    const store = await addLocation(service, "Downtown Store", "garage");

    expect(await saveStaff(service, {})).toMatchObject({ locationId: workshop.publicId });
    expect(await saveStaff(service, { firstName: "Eleni", locationId: store.publicId })).toMatchObject({ locationId: store.publicId });
    await expect(saveStaff(service, { locationId: "LOC-NOPE0000" })).rejects.toMatchObject({ status: 404, message: "Location not found" });
  });

  it("blocks deleting that location, and the delete guard lists the staff member", async () => {
    const { service } = await freshBusinessFile();
    const workshop = await addLocation(service, "Central Workshop", "garage");
    const person = await saveStaff(service, {});
    const manual = [{ key: "personnel", label: "Personnel record", kind: "manual", count: 1 }];
    const analysis = {
      entityType: "location",
      publicId: workshop.publicId,
      blockers: manual,
      cascadeable: [],
      manual,
      canDelete: false,
      canCascade: false,
    };

    expect(await call(service, "entities.deleteAnalyze", { id: workshop.publicId })).toEqual(analysis);
    await expect(
      call(service, "locations.deleteLocation", { id: workshop.publicId, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ status: 409, code: "DELETE_BLOCKED", details: analysis });

    // Once the staff member is deleted, so can the location be.
    await call(service, "personnel.deletePersonnel", { id: person.publicId, clientMutationId: crypto.randomUUID() });
    expect(await call(service, "locations.deleteLocation", { id: workshop.publicId, clientMutationId: crypto.randomUUID() })).toEqual({
      success: true,
    });
  });
});

describe("staff member writes", () => {
  it("replay a repeated client mutation id without a duplicate row", async () => {
    const { service, path } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");

    const args = { firstName: "Nikos", lastName: "Mastoras", employmentType: "full_time", employmentStatus: "active", clientMutationId: "p-1" };
    const first = await call(service, "personnel.upsertPersonnel", args);
    expect(await call(service, "personnel.upsertPersonnel", args)).toEqual(first);
    await expect(call(service, "personnel.upsertPersonnel", { ...args, firstName: "Other" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    // The same client-made public id with a fresh client mutation id edits it, never duplicates it.
    await saveStaff(service, { id: first.publicId, expectedVersion: await versionOf(service, "personnel.listPersonnel", first.publicId), department: "Workshop" });

    const del = { id: first.publicId, clientMutationId: "p-del" };
    expect(await call(service, "personnel.deletePersonnel", del)).toEqual({ success: true });
    expect(await call(service, "personnel.deletePersonnel", del)).toEqual({ success: true });

    const db = await inspect(path);
    expect(db.all("SELECT public_id, department, version, deleted_at IS NOT NULL AS deleted FROM personnel")).toEqual([
      { public_id: first.publicId, department: "Workshop", version: 3, deleted: 1 },
    ]);
  });

  it("refuse a save or delete based on a stale version", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const created = await saveStaff(service, {});
    await saveStaff(service, { id: created.publicId, department: "Workshop", expectedVersion: 1 });

    await expect(saveStaff(service, { id: created.publicId, department: "Stale", expectedVersion: 1 })).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      details: { expectedVersion: 1, currentVersion: 2 },
    });
    await expect(
      call(service, "personnel.deletePersonnel", { id: created.publicId, expectedVersion: 1, clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await call(service, "personnel.listPersonnel"))[0]).toMatchObject({ department: "Workshop", version: 2 });
  });
});

describe("staff member changes in History", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; action: string; entityType: string; changeSource: string; reversible: boolean }>)
      .filter((e) => e.entityType === "personnel")
      .reverse(); // oldest first
  const undo = (service: LocalService, id: string) => call(service, "activity.reverse", { id, clientMutationId: crypto.randomUUID() });

  it("show the desktop app as change source, and undoing an edit, a deletion and a creation restores what was there", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const created = await saveStaff(service, { ...JOB_TITLE, workingHours: { "1": { open: true, from: "09:00", to: "17:00" } } });
    await saveStaff(service, { id: created.publicId, expectedVersion: await versionOf(service, "personnel.listPersonnel", created.publicId), department: "Workshop", workingHours: { "1": { open: false, from: "10:00", to: "14:00" } } });
    await call(service, "personnel.deletePersonnel", { id: created.publicId, clientMutationId: crypto.randomUUID() });

    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.changeSource, e.reversible])).toEqual([
      ["create", "desktop", true],
      ["update", "desktop", true],
      ["delete", "desktop", true],
    ]);

    expect(await undo(service, entries[2].id)).toEqual({ reversed: true });
    expect(await call(service, "personnel.listPersonnel")).toEqual([
      expect.objectContaining({ publicId: created.publicId, department: "Workshop" }),
    ]);

    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect((await call(service, "personnel.listPersonnel"))[0]).toMatchObject({
      ...JOB_TITLE,
      department: null,
      workingHours: { "1": { open: true, from: "09:00", to: "17:00" } },
    });

    expect(await undo(service, entries[0].id)).toEqual({ reversed: true });
    expect(await call(service, "personnel.listPersonnel")).toEqual([]);
  });

  it("refuse to undo a staff member's creation while their shifts remain", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const person = await saveStaff(service, {});
    const shift = await call(service, "shifts.upsertShift", {
      personnelId: person.publicId, date: "2026-07-06", startTime: "09:00", endTime: "17:00", clientMutationId: crypto.randomUUID(),
    });
    const [created] = await history(service);

    expect(await undo(service, created.id)).toEqual({ reversed: false, reason: "blocked", blockers: [{ label: "Shift", count: 1 }] });
    await call(service, "shifts.deleteShift", { id: shift.id, clientMutationId: crypto.randomUUID() });
    expect(await undo(service, created.id)).toEqual({ reversed: true });
  });

  it("count the Staff page's tiles on the service, the contracts ending soon on the business calendar", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    // Offsets well away from today, so the business day and the computer's never disagree here.
    const day = (offset: number) => addDays(new Date().toISOString().slice(0, 10), offset);
    const later = await saveStaff(service, { firstName: "Later", endDate: day(20) });
    const sooner = await saveStaff(service, { firstName: "Sooner", endDate: day(5) });
    await saveStaff(service, { firstName: "Far", endDate: day(60) });
    await saveStaff(service, { firstName: "Gone", endDate: day(-5), employmentStatus: "on_leave" });

    const page = await call(service, "pageData.getPersonnelPageData");

    expect(page.personnel).toHaveLength(4);
    expect(page.metrics).toEqual({
      totalPersonnel: 4,
      activePersonnel: 3,
      onLeavePersonnel: 1,
      contractsEndingSoon: [sooner.id, later.id],
    });
  });
});

describe("work naming a staff member", () => {
  it("keeps a repair order's technician by id and refuses one not on file", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const person = await saveStaff(service, {});
    const vehicle = await call(service, "vehicles.upsertVehicle", { ownership: "customer", make: "Fiat", model: "Panda", licensePlate: "IKX-1234", clientMutationId: crypto.randomUUID() });
    const order = await call(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, technicianId: person.publicId, clientMutationId: crypto.randomUUID() });
    expect(order.technicianId).toBe(person.publicId);
    await expect(
      call(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, technicianId: "PER-ZZZZZZZZ", clientMutationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("blocks deleting a staff member with an upcoming appointment; a cascade unlinks open repair orders and deletes their time off", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service, "Central Workshop", "garage");
    const person = await saveStaff(service, {});
    const vehicle = await call(service, "vehicles.upsertVehicle", { ownership: "customer", make: "Fiat", model: "Panda", licensePlate: "IKX-1234", clientMutationId: crypto.randomUUID() });
    const order = await call(service, "repairOrders.upsertRepairOrder", { vehicleId: vehicle.id, technicianId: person.publicId, clientMutationId: crypto.randomUUID() });
    const appointment = await call(service, "serviceAppointments.upsertServiceAppointment", {
      personnelId: person.publicId, scheduledStart: `${addDays(new Date().toISOString().slice(0, 10), 30)}T10:00`, durationMinutes: 30, status: "scheduled", clientMutationId: crypto.randomUUID(),
    });

    await expect(call(service, "personnel.deletePersonnel", { id: person.publicId, cascade: true, clientMutationId: crypto.randomUUID() }))
      .rejects.toMatchObject({ code: "DELETE_BLOCKED" });

    const timeOffFor = (personnelIds: string[]) => call(service, "staffAvailability.upsertStaffAvailability", {
      personnelIds, kind: "off", startDate: "2030-03-04", endDate: "2030-03-04", allDay: true, clientMutationId: crypto.randomUUID(),
    });
    const colleague = await saveStaff(service, { firstName: "Eleni" });
    const timeOff = await timeOffFor([person.publicId]);
    const shared = await timeOffFor([person.publicId, colleague.publicId]);
    await call(service, "serviceAppointments.deleteServiceAppointment", { id: appointment.publicId, clientMutationId: crypto.randomUUID() });
    await call(service, "personnel.deletePersonnel", { id: person.publicId, cascade: true, clientMutationId: crypto.randomUUID() });
    expect((await call(service, "repairOrders.getRepairOrder", { id: order.id })).technicianId).toBeNull();
    // Their own time off goes with them; time off shared with a colleague stays.
    const left = (await call(service, "staffAvailability.listStaffAvailability", {})).map((entry: { id: string }) => entry.id);
    expect(left).not.toContain(timeOff.id);
    expect(left).toContain(shared.id);
    // The shared entry still saves while it names them.
    await expect(call(service, "staffAvailability.upsertStaffAvailability", {
      id: shared.id, expectedVersion: shared.version, personnelIds: [person.publicId, colleague.publicId], kind: "off", startDate: "2030-03-04", endDate: "2030-03-05", allDay: true, clientMutationId: crypto.randomUUID(),
    })).resolves.toMatchObject({ endDate: "2030-03-05" });

    // Undoing their creation waits while the shared time off names them; undoing the delete brings their own back.
    const entries = (await call(service, "activity.list")).entries as Array<{ id: string; action: string; entityType: string; entityId: string }>;
    const ofPerson = (action: string) => entries.find((e) => e.entityType === "personnel" && e.entityId === person.publicId && e.action === action)!;
    expect(await call(service, "activity.reverseAnalyze", { id: ofPerson("create").id })).toMatchObject({
      blockers: expect.arrayContaining([{ label: "Closure", count: 1 }]),
    });
    await call(service, "activity.reverse", { id: ofPerson("delete").id, clientMutationId: crypto.randomUUID() });
    expect((await call(service, "staffAvailability.listStaffAvailability", { personnelId: person.publicId })).map((entry: { id: string }) => entry.id))
      .toEqual(expect.arrayContaining([timeOff.id, shared.id]));
  });
});
