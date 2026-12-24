// Appointments on the internal schedule, through the local service's dispatch.
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

const ALL_WEEK = Object.fromEntries(
  ["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, { open: true, from: "09:00", to: "12:00" }]),
);

/** A business file with a location, a one-hour consultation and a staff member who offers it 09:00-12:00 every day. */
async function scheduleFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  const location = await addLocation(service, "Consultation Studio", "office");
  const topic = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consultation",
    defaultPrice: 50,
    itemType: "service",
    unitLabel: "service",
    appointmentDurationMinutes: 60,
    locationId: location.publicId,
    manualTemplate: { categoryCode: "96.02", categoryLabel: "Personal services", templateName: "Consultation" },
  });
  const staff = await mutate(service, "personnel.upsertPersonnel", {
    firstName: "Maria",
    lastName: "Staff",
    employmentType: "full_time",
    employmentStatus: "active",
    locationId: location.publicId,
    workingHours: ALL_WEEK,
    bookableServiceIds: [topic.id],
  });
  return { ...file, locationId: location.publicId as string, serviceId: topic.id as string, staffId: staff.publicId as string };
}

describe("appointments on the internal schedule", () => {
  it("book a staff member without any vehicle, carrying the customer's contact details and the staff member's location", async () => {
    const { service, path, staffId, serviceId, locationId } = await scheduleFile();

    const saved = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      personnelId: staffId,
      serviceId,
      customerName: "Maria",
      customerPhone: "6900000000",
      customerEmail: "maria@example.test",
      scheduledStart: "2030-07-22T10:00",
      scheduledEnd: "2030-07-22T11:00",
      status: "scheduled",
      appointmentType: "service",
      notes: "First consultation",
    });

    expect(saved.publicId).toMatch(/^APT-/);
    expect(await call(service, "serviceAppointments.listServiceAppointments")).toEqual([saved]);
    const db = await inspect(path);
    expect(
      db.all(
        "SELECT customer_name, customer_phone, customer_email, personnel_id, service_id, vehicle_id, location_id, status, appointment_type, total_price, duration_minutes FROM service_appointments",
      ),
    ).toEqual([
      {
        customer_name: "Maria",
        customer_phone: "6900000000",
        customer_email: "maria@example.test",
        personnel_id: staffId,
        service_id: serviceId,
        vehicle_id: null,
        location_id: locationId,
        status: "scheduled",
        appointment_type: "service",
        total_price: 50,
        duration_minutes: 60,
      },
    ]);
    expect(db.all("SELECT count(*) AS n FROM vehicles")).toEqual([{ n: 0 }]);
  });
});

describe("an appointment's length", () => {
  it("is from its start to its end, whichever of the two or the minutes is sent, and stays with an edit that sends neither", async () => {
    const { service, staffId, serviceId } = await scheduleFile();
    const save = (args: Record<string, unknown>) => mutate(service, "serviceAppointments.upsertServiceAppointment", { personnelId: staffId, customerName: "Walk-in", ...args });
    // An end that is sent decides, whatever the topic's own length is.
    const booked = await save({ serviceId, scheduledStart: `${MONDAY}T09:00`, scheduledEnd: `${MONDAY}T10:30`, durationMinutes: 60 });
    expect(booked).toMatchObject({ durationMinutes: 90, scheduledEnd: `${MONDAY}T10:30` });
    const moved = await save({ id: booked.publicId, expectedVersion: booked.version, serviceId, scheduledStart: `${MONDAY}T11:00` });
    expect(moved).toMatchObject({ durationMinutes: 90, scheduledEnd: `${MONDAY}T12:30` });
    const shorter = await save({ id: booked.publicId, expectedVersion: moved.version, serviceId, scheduledStart: `${MONDAY}T11:00`, durationMinutes: 45 });
    expect(shorter).toMatchObject({ durationMinutes: 45, scheduledEnd: `${MONDAY}T11:45` });
    // A service with no length of its own leaves the appointment the one it had.
    const plain = await mutate(service, "catalog.upsertCatalogItem", { customName: "Visit", itemType: "service", unitLabel: "service", manualTemplate: { templateName: "Visit" } });
    const visit = await save({ personnelId: null, scheduledStart: `${MONDAY}T18:00`, durationMinutes: 90 });
    expect(await save({ id: visit.publicId, expectedVersion: visit.version, personnelId: null, serviceId: plain.id, scheduledStart: `${MONDAY}T19:00` })).toMatchObject({ durationMinutes: 90, scheduledEnd: `${MONDAY}T20:30` });
    // A staff member's own length and price for the service, which the free times are found for, are what is booked.
    await mutate(service, "personnel.upsertPersonnel", {
      id: staffId, expectedVersion: await versionOf(service, "personnel.listPersonnel", staffId), firstName: "Maria", lastName: "Staff", employmentType: "full_time", employmentStatus: "active",
      workingHours: ALL_WEEK, bookableServiceIds: [serviceId], bookableServiceOverrides: { [serviceId]: { durationMinutes: 75, price: 55 } },
    });
    expect(await save({ serviceId, scheduledStart: "2030-07-23T09:00" })).toMatchObject({ durationMinutes: 75, scheduledEnd: "2030-07-23T10:15", totalPrice: 55 });
    // Overnight in the workshop: the minutes stop at a day, the end does not.
    expect(await save({ scheduledStart: `${MONDAY}T14:00`, scheduledEnd: "2030-07-24T10:00", personnelId: null })).toMatchObject({ durationMinutes: 1440, scheduledEnd: "2030-07-24T10:00" });
  });

  // Regression: the end was written down as a time that reads back as another moment, so the next edit made the
  // appointment an hour longer (Athens), or was refused for ending before it starts (New York).
  it.each([
    ["Europe/Athens", "2027-10-31T02:30", 60],
    ["America/New_York", "2027-11-07T01:30", 60],
    ["America/New_York", "2027-11-07T01:45", 30],
  ])("stays over the night the clocks go back: %s, %s for %i minutes", async (timeZone, scheduledStart, durationMinutes) => {
    const { service } = await scheduleFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone });
    const save = (args: Record<string, unknown>) => mutate(service, "serviceAppointments.upsertServiceAppointment", { customerName: "Night", scheduledStart, ...args });
    const booked = await save({ durationMinutes });
    expect(booked).toMatchObject({ durationMinutes, scheduledEnd: null });
    const edited = await save({ id: booked.publicId, expectedVersion: booked.version, scheduledEnd: booked.scheduledEnd, durationMinutes: booked.durationMinutes, notes: "Call first" });
    expect(edited).toMatchObject({ durationMinutes, scheduledEndUtc: booked.scheduledEndUtc, notes: "Call first" });
    // An end outside that hour is written down as ever.
    expect((await save({ durationMinutes: 240 })).scheduledEnd).toMatch(/T0[45]:/);
  });
});

/** A Monday far enough ahead that none of its slots is past. */
const MONDAY = "2030-07-22";

const book = (service: LocalService, staffId: string, start: string, end: string, args: Record<string, unknown> = {}) =>
  mutate(service, "serviceAppointments.upsertServiceAppointment", {
    personnelId: staffId,
    customerName: "Walk-in",
    scheduledStart: `${MONDAY}T${start}`,
    scheduledEnd: `${MONDAY}T${end}`,
    status: "scheduled",
    appointmentType: "service",
    ...args,
  });

const slotsOn = async (service: LocalService, staffId: string, args: Record<string, unknown> = {}, date = MONDAY) => {
  const { days } = await call(service, "serviceAppointments.getAvailableSlots", { staffId, from: date, to: date, ...args });
  return (days.find((day: { date: string }) => day.date === date)?.slots ?? []) as string[];
};

const saveSchedule = (service: LocalService, args: Record<string, unknown>) =>
  changeSettings(service, "settings.updateScheduleSettings", args);

describe("an edit that leaves the type out", () => {
  // Regression: the schedule's drag and its dialog always sent "service",
  // turning a workshop diagnosis or inspection into a service visit.
  it("keeps the workshop type the appointment had", async () => {
    const { service, staffId, serviceId, locationId } = await scheduleFile();
    const saved = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      personnelId: staffId,
      serviceId,
      locationId,
      scheduledStart: "2030-07-22T10:00",
      status: "scheduled",
      appointmentType: "diagnosis",
    });
    const { appointmentType: _type, scheduledEnd: _end, ...rest } = saved;
    const moved = await mutate(service, "serviceAppointments.upsertServiceAppointment", {
      ...rest,
      id: saved.publicId,
      personnelId: staffId,
      serviceId,
      scheduledStart: "2030-07-22T11:00",
      expectedVersion: saved.version,
    });
    expect(moved.appointmentType).toBe("diagnosis");
  });
});

describe("the slot engine on the internal schedule", () => {
  it("offers the staff member's hours on the slot grid, minus booked time", async () => {
    const { service, staffId, serviceId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });

    expect(await slotsOn(service, staffId)).toEqual(["09:00", "10:00", "11:00"]);
    // The topic's 60 minutes on a 30-minute grid span two grid slots.
    await saveSchedule(service, { slotMinutes: 30 });
    expect(await slotsOn(service, staffId, { serviceId })).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
    await saveSchedule(service, { slotMinutes: 60 });

    const tuesday = await book(service, staffId, "10:00", "11:00", { scheduledStart: "2030-07-23T10:00", scheduledEnd: "2030-07-23T11:00" });
    expect(await slotsOn(service, staffId)).toEqual(["09:00", "10:00", "11:00"]); // another day's booking
    await mutate(service, "serviceAppointments.deleteServiceAppointment", { id: tuesday.publicId });

    const booked = await book(service, staffId, "10:00", "11:00");
    expect(await slotsOn(service, staffId)).toEqual(["09:00", "11:00"]);
    await book(service, staffId, "09:00", "10:00");
    expect(await slotsOn(service, staffId)).toEqual(["11:00"]);
    // Moving the excluded appointment is offered its own time back.
    expect(await slotsOn(service, staffId, { excludeAppointmentId: booked.publicId })).toEqual(["10:00", "11:00"]);

    // A day the staff member doesn't work has no slots.
    await mutate(service, "personnel.upsertPersonnel", {
      id: staffId,
      expectedVersion: await versionOf(service, "personnel.listPersonnel", staffId),
      firstName: "Maria",
      lastName: "Staff",
      employmentType: "full_time",
      employmentStatus: "active",
      workingHours: { ...ALL_WEEK, "1": { open: false, from: "09:00", to: "12:00" } },
      bookableServiceIds: [serviceId],
    });
    expect(await slotsOn(service, staffId)).toEqual([]);
  });

  it("follows the slot length, buffer and anchoring saved in the schedule settings", async () => {
    const { service, staffId } = await scheduleFile();
    await mutate(service, "personnel.upsertPersonnel", {
      id: staffId,
      expectedVersion: await versionOf(service, "personnel.listPersonnel", staffId),
      firstName: "Maria",
      lastName: "Staff",
      employmentType: "full_time",
      employmentStatus: "active",
      workingHours: Object.fromEntries(Object.keys(ALL_WEEK).map((day) => [day, { open: true, from: "09:15", to: "12:15" }])),
    });

    await saveSchedule(service, { slotMinutes: 60, anchorMode: "clock" });
    expect(await slotsOn(service, staffId)).toEqual(["10:00", "11:00"]);
    await saveSchedule(service, { anchorMode: "open" });
    expect(await slotsOn(service, staffId)).toEqual(["09:15", "10:15", "11:15"]);

    await saveSchedule(service, { slotMinutes: 30, anchorMode: "clock" });
    expect(await slotsOn(service, staffId, { durationMinutes: 30 })).toEqual(["09:30", "10:00", "10:30", "11:00", "11:30"]);
    await book(service, staffId, "10:30", "11:00");
    await saveSchedule(service, { bufferMinutes: 15 });
    // 15 minutes kept free either side of 10:30-11:00; back-to-back is on by default, so 11:15 follows the buffer.
    expect(await slotsOn(service, staffId, { durationMinutes: 30 })).toEqual(["09:30", "11:15", "11:30"]);
  });

  it("holds a booking saved without an end for its duration, not the rest of the day", async () => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });
    await book(service, staffId, "09:00", "", { scheduledEnd: null, durationMinutes: 60 });
    expect(await slotsOn(service, staffId)).toEqual(["10:00", "11:00"]);
  });

  it("follows the back-to-back rule: off keeps to the grid, on also starts right after a booking, only offers just those", async () => {
    const { service, staffId } = await scheduleFile();
    await book(service, staffId, "09:00", "09:30");

    await saveSchedule(service, { slotMinutes: 60, backToBack: "off" });
    expect(await slotsOn(service, staffId)).toEqual(["10:00", "11:00"]);
    await saveSchedule(service, { backToBack: "on" });
    expect(await slotsOn(service, staffId)).toEqual(["09:30", "10:00", "11:00"]);
    await saveSchedule(service, { backToBack: "only" });
    expect(await slotsOn(service, staffId)).toEqual(["09:30"]);
  });
});

describe("the business time zone on the internal schedule", () => {
  afterEach(() => vi.useRealTimers());

  it("decides which of today's slots are already past", async () => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "Asia/Tokyo" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-07-22T01:30:00Z")); // 10:30 on Monday in Tokyo, 18:30 on Sunday in Los Angeles

    expect((await call(service, "serviceAppointments.getAvailableSlots", { staffId, to: MONDAY })).days).toEqual([
      { date: MONDAY, slots: ["11:00"] },
    ]);

    await changeSettings(service, "settings.updateTimeZone", { timeZone: "America/Los_Angeles" });
    expect(await call(service, "settings.getSettings")).toMatchObject({ timeZone: "America/Los_Angeles" });
    // Sunday's slots there are all past; Monday's are all ahead.
    expect((await call(service, "serviceAppointments.getAvailableSlots", { staffId, to: MONDAY })).days).toEqual([
      { date: MONDAY, slots: ["09:00", "10:00", "11:00"] },
    ]);
  });
});

describe("a staff member's availability on the internal schedule", () => {
  const timeOff = (service: LocalService, personnelId: string, extra: Record<string, unknown>) =>
    mutate(service, "staffAvailability.upsertStaffAvailability", {
      personnelIds: [personnelId], kind: "off", startDate: "2030-07-01", endDate: "2030-07-01", allDay: true, ...extra,
    });

  it("refuses a closed day or special hours on a date that doesn't exist, and time off that ends before it starts", async () => {
    const { service, staffId } = await scheduleFile();
    for (const args of [{ closures: ["2030-02-30"] }, { specialHours: { "2030-02-30": { open: true, from: "09:00", to: "12:00" } } }]) {
      await expect(saveSchedule(service, args)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    await expect(timeOff(service, staffId, { startDate: "2030-02-30" })).rejects.toMatchObject({ status: 400 });
    await expect(timeOff(service, staffId, { startDate: MONDAY, endDate: "2030-07-21" })).rejects.toMatchObject({ status: 400 });
    await expect(timeOff(service, staffId, { startDate: MONDAY, allDay: false, startTime: "10:00", endTime: "09:00" })).rejects.toMatchObject({ status: 400 });
  });

  it.each([
    { name: "a one-off day off", extra: { startDate: MONDAY, endDate: MONDAY }, free: [] as string[] },
    { name: "a weekly morning off", extra: { allDay: false, startTime: "09:00", endTime: "10:00", recurrence: { frequency: "weekly", interval: 1, until: "2030-07-31", weekdays: [1] } }, free: ["10:00", "11:00"] },
    { name: "a monthly day off", extra: { startDate: "2030-06-22", recurrence: { frequency: "monthly", interval: 1, until: "2030-12-31" } }, free: [] as string[] },
    { name: "time off from the evening before to mid-morning", extra: { startDate: "2030-07-21", endDate: MONDAY, allDay: false, startTime: "18:00", endTime: "10:00" }, free: ["10:00", "11:00"] },
  ])("$name removes the staff member's slots and refuses an appointment inside it", async ({ extra, free }) => {
    const { service, staffId } = await scheduleFile();
    const colleague = await mutate(service, "personnel.upsertPersonnel", {
      firstName: "Eleni",
      lastName: "Colleague",
      employmentType: "full_time",
      employmentStatus: "active",
      workingHours: ALL_WEEK,
    });
    await saveSchedule(service, { slotMinutes: 60 });
    await timeOff(service, staffId, extra);

    expect(await slotsOn(service, staffId)).toEqual(free);
    expect(await slotsOn(service, colleague.publicId)).toEqual(["09:00", "10:00", "11:00"]);
    expect(await slotsOn(service, staffId, {}, "2030-07-23")).toEqual(["09:00", "10:00", "11:00"]); // the Tuesday after

    await expect(book(service, staffId, "09:00", "10:00")).rejects.toMatchObject({ code: "STAFF_CLOSED" });
    await book(service, colleague.publicId, "09:00", "10:00");
    expect((await call(service, "serviceAppointments.listServiceAppointments")).map((a: any) => a.personnelId)).toEqual([
      colleague.publicId,
    ]);
  });

  it("works special hours instead of the usual ones on a date, and lists, edits and deletes an entry", async () => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });
    const hours = await mutate(service, "staffAvailability.upsertStaffAvailability", {
      personnelIds: [staffId], kind: "hours", startDate: MONDAY, startTime: "13:00", endTime: "15:00",
    });
    expect(hours).toMatchObject({ id: expect.stringMatching(/^SAV-/), endDate: MONDAY, allDay: false, recurrence: null });
    expect(await slotsOn(service, staffId)).toEqual(["13:00", "14:00"]);

    const moved = await mutate(service, "staffAvailability.upsertStaffAvailability", {
      id: hours.id, expectedVersion: hours.version, personnelIds: [staffId], kind: "hours", startDate: MONDAY, startTime: "10:00", endTime: "11:00",
    });
    expect(await slotsOn(service, staffId)).toEqual(["10:00"]);
    expect(await call(service, "staffAvailability.listStaffAvailability", { personnelId: staffId })).toEqual([expect.objectContaining({ id: hours.id })]);

    await mutate(service, "staffAvailability.deleteStaffAvailability", { id: hours.id, expectedVersion: moved.version });
    expect(await call(service, "staffAvailability.listStaffAvailability", {})).toEqual([]);
    expect(await slotsOn(service, staffId)).toEqual(["09:00", "10:00", "11:00"]);
  });

  it("is one entry for several staff members or for everyone, edited and deleted together", async () => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });
    const colleague = await mutate(service, "personnel.upsertPersonnel", {
      firstName: "Eleni", lastName: "Colleague", employmentType: "full_time", employmentStatus: "active", workingHours: ALL_WEEK,
    });
    const both = await timeOff(service, staffId, { personnelIds: [staffId, colleague.publicId, staffId], startDate: MONDAY, endDate: MONDAY });
    expect(both).toMatchObject({ personnelIds: [staffId, colleague.publicId], everyone: false });
    expect(await slotsOn(service, staffId)).toEqual([]);
    expect(await slotsOn(service, colleague.publicId)).toEqual([]);
    expect(await call(service, "staffAvailability.listStaffAvailability", { personnelId: colleague.publicId })).toEqual([expect.objectContaining({ id: both.id })]);

    // Everyone: every staff member, one hired later too; the list it was sent is dropped.
    const all = await mutate(service, "staffAvailability.upsertStaffAvailability", {
      id: both.id, expectedVersion: both.version, everyone: true, personnelIds: [staffId], kind: "off", startDate: "2030-07-23", allDay: true,
    });
    expect(all).toMatchObject({ id: both.id, personnelIds: [], everyone: true });
    const hired = await mutate(service, "personnel.upsertPersonnel", {
      firstName: "Nikos", lastName: "New", employmentType: "full_time", employmentStatus: "active", workingHours: ALL_WEEK,
    });
    for (const id of [staffId, colleague.publicId, hired.publicId]) {
      expect(await slotsOn(service, id, {}, "2030-07-23")).toEqual([]);
      expect(await slotsOn(service, id)).toEqual(["09:00", "10:00", "11:00"]);
    }

    await mutate(service, "staffAvailability.deleteStaffAvailability", { id: all.id, expectedVersion: all.version });
    expect(await slotsOn(service, hired.publicId, {}, "2030-07-23")).toEqual(["09:00", "10:00", "11:00"]);

    // Nobody, or a staff member who isn't there, is refused.
    await expect(timeOff(service, staffId, { personnelIds: [] })).rejects.toMatchObject({ status: 400 });
    await expect(timeOff(service, staffId, { personnelIds: [staffId, "PER-MISSING1"] })).rejects.toMatchObject({ status: 404 });
  });

  it("lists the appointments still to come that time off would fall on, before it is saved; saving still goes ahead", async () => {
    const { service, staffId } = await scheduleFile();
    const colleague = await mutate(service, "personnel.upsertPersonnel", {
      firstName: "Eleni", lastName: "Colleague", employmentType: "full_time", employmentStatus: "active", workingHours: ALL_WEEK,
    });
    const morning = await book(service, staffId, "09:00", "10:00", { customerName: "Morning Client" });
    await book(service, staffId, "11:00", "12:00", { customerName: "Late Client" });
    await book(service, colleague.publicId, "09:00", "10:00", { customerName: "Colleague Client" });
    await book(service, staffId, "10:00", "11:00", { status: "cancelled" });
    // Long past and never marked done: not warned about.
    await book(service, staffId, "", "", { customerName: "Past Client", scheduledStart: "2020-07-20T09:00", scheduledEnd: "2020-07-20T10:00" });
    const draft = { kind: "off", startDate: MONDAY, endDate: MONDAY, allDay: false, startTime: "09:30", endTime: "10:30" };
    const overlapping = (args: Record<string, unknown>) =>
      call(service, "staffAvailability.listOverlappingAppointments", { ...draft, ...args });

    expect(await overlapping({ personnelIds: [staffId] })).toEqual([
      { id: morning.publicId, personnelId: staffId, customerName: "Morning Client", scheduledStart: `${MONDAY}T09:00`, scheduledEnd: `${MONDAY}T10:00` },
    ]);
    expect((await overlapping({ everyone: true })).map((a: any) => a.customerName)).toEqual(["Morning Client", "Colleague Client"]);
    expect(await overlapping({ personnelIds: [staffId], startTime: "10:00", endTime: "11:00" })).toEqual([]);
    expect(await overlapping({ personnelIds: [staffId], kind: "hours" })).toEqual([]);
    // A weekly repeat falls on Monday too.
    expect(await overlapping({ personnelIds: [staffId], startDate: "2030-07-15", endDate: "2030-07-15", allDay: true, recurrence: { frequency: "weekly", interval: 1 } }))
      .toHaveLength(2);
    expect((await overlapping({ personnelIds: [staffId], startDate: "2020-07-20", endDate: "2020-07-20", allDay: true, recurrence: { frequency: "weekly", interval: 1 } }))
      .map((a: any) => a.customerName)).toEqual(["Morning Client", "Late Client"]);

    // The warning doesn't stop the save.
    await expect(timeOff(service, staffId, { ...draft, personnelIds: [staffId] })).resolves.toMatchObject({ id: expect.stringMatching(/^SAV-/) });
  });
});

describe("an appointment under time off recorded over it", () => {
  it("can still be edited and completed, but not moved to another time inside the time off", async () => {
    const { service, staffId } = await scheduleFile();
    const booked = await book(service, staffId, "09:00", "10:00");
    await mutate(service, "staffAvailability.upsertStaffAvailability", { personnelIds: [staffId], kind: "off", startDate: MONDAY, endDate: MONDAY, allDay: true });

    const noted = await book(service, staffId, "09:00", "10:00", { id: booked.publicId, expectedVersion: booked.version, notes: "Came in anyway" });
    expect(noted.notes).toBe("Came in anyway");
    await expect(book(service, staffId, "10:00", "11:00", { id: booked.publicId, expectedVersion: noted.version })).rejects.toMatchObject({ status: 409 });
    const done = await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: booked.publicId, expectedVersion: noted.version, status: "completed" });
    expect(done.status).toBe("completed");
  });

  it("does not take its time back once cancelled", async () => {
    const { service, staffId } = await scheduleFile();
    const booked = await book(service, staffId, "09:00", "10:00");
    const cancelled = await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: booked.publicId, expectedVersion: booked.version, status: "cancelled" });
    await mutate(service, "staffAvailability.upsertStaffAvailability", { personnelIds: [staffId], kind: "off", startDate: MONDAY, endDate: MONDAY, allDay: true });

    await expect(
      mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: booked.publicId, expectedVersion: cancelled.version, status: "scheduled" }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(book(service, staffId, "09:00", "10:00", { id: booked.publicId, expectedVersion: cancelled.version })).rejects.toMatchObject({ status: 409 });
  });
});

describe("double booking a staff member", () => {
  it("saves one of two overlapping appointments from two windows and refuses the other clearly, losing no write", async () => {
    const { service, path, staffId } = await scheduleFile();

    const outcomes = await Promise.allSettled([
      book(service, staffId, "10:00", "11:00", { customerName: "Window A" }),
      book(service, staffId, "10:30", "11:30", { customerName: "Window B" }),
    ]);
    const saved = outcomes.filter((r): r is PromiseFulfilledResult<any> => r.status === "fulfilled");
    const refused = outcomes.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(saved).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toMatchObject({
      code: "SLOT_TAKEN",
      status: 409,
      message: "This staff member already has an appointment at that time.",
    });

    const db = await inspect(path);
    expect(db.all("SELECT public_id, customer_name FROM service_appointments")).toEqual([
      { public_id: saved[0].value.publicId, customer_name: saved[0].value.customerName },
    ]);
    expect(db.all("SELECT action FROM activity_log WHERE entity_type = 'service_appointment'")).toEqual([{ action: "create" }]);
  });

  it("keeps the business's buffer between two appointments, as the slot finder does", async () => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 30, bufferMinutes: 15 });
    await book(service, staffId, "10:00", "11:00");

    await expect(book(service, staffId, "11:00", "11:30")).rejects.toMatchObject({ code: "SLOT_TAKEN" });
    await book(service, staffId, "11:15", "11:45");
  });

  it("returns the same appointment for a repeated client mutation id, without a second row", async () => {
    const { service, path, staffId } = await scheduleFile();
    const args = {
      personnelId: staffId,
      customerName: "Retry",
      scheduledStart: `${MONDAY}T10:00`,
      scheduledEnd: `${MONDAY}T11:00`,
      status: "scheduled",
      appointmentType: "service",
      clientMutationId: "same-submit",
    };
    const first = await call(service, "serviceAppointments.upsertServiceAppointment", args);
    expect(await call(service, "serviceAppointments.upsertServiceAppointment", args)).toEqual(first);
    expect((await inspect(path)).all("SELECT count(*) AS n FROM service_appointments")).toEqual([{ n: 1 }]);
  });

  it.each(["cancelled", "no_show"])("is allowed over a %s appointment, which also no longer blocks the slot", async (status) => {
    const { service, staffId } = await scheduleFile();
    await saveSchedule(service, { slotMinutes: 60 });
    const first = await book(service, staffId, "10:00", "11:00");
    await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: first.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", first.publicId), status });

    expect(await slotsOn(service, staffId)).toEqual(["09:00", "10:00", "11:00"]);
    await book(service, staffId, "10:00", "11:00", { customerName: "Took the slot" });
    // Reopening the freed appointment would double-book the staff member.
    await expect(
      mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: first.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", first.publicId), status: "scheduled" }),
    ).rejects.toMatchObject({ code: "SLOT_TAKEN" });
  });

  it("is allowed over a deleted appointment", async () => {
    const { service, staffId } = await scheduleFile();
    const first = await book(service, staffId, "10:00", "11:00");
    await expect(book(service, staffId, "10:00", "11:00")).rejects.toMatchObject({ code: "SLOT_TAKEN" });
    await mutate(service, "serviceAppointments.deleteServiceAppointment", { id: first.publicId });

    await book(service, staffId, "10:00", "11:00", { customerName: "Took the slot" });
    expect((await call(service, "serviceAppointments.listServiceAppointments")).map((a: any) => a.customerName)).toEqual([
      "Took the slot",
    ]);
  });
});

describe("an appointment's status (APPOINTMENT_MACHINE)", () => {
  it("reopens a closed appointment to scheduled but refuses a nonsense move", async () => {
    const { service, staffId } = await scheduleFile();
    const saved = await book(service, staffId, "10:00", "11:00");
    const move = async (status: string) =>
      mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: saved.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", saved.publicId), status });

    await move("no_show");
    await expect(move("in_progress")).rejects.toThrow("cannot move from no_show to in_progress");
    await move("scheduled");
    await move("completed");
    await move("scheduled");
  });
});

describe("appointment side effects", () => {
  it("creating, editing, moving, cancelling or deleting an appointment creates no repair order, stock movement, sale or invoice", async () => {
    const { service, path, staffId, serviceId } = await scheduleFile();
    const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Side Effect Check", country: "GRC" });
    const saved = await book(service, staffId, "09:00", "10:00", { customerId: customer.publicId, serviceId });
    await book(service, staffId, "10:00", "11:00", { id: saved.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", saved.publicId), customerId: customer.publicId, serviceId, notes: "Edited" });
    await mutate(service, "serviceAppointments.updateServiceAppointmentStatus", { id: saved.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", saved.publicId), status: "completed" });
    await mutate(service, "serviceAppointments.deleteServiceAppointment", { id: saved.publicId });

    const db = await inspect(path);
    const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
    // A table whose module is not on the business file yet has no rows to count.
    const rows = (table: string) => (tables.has(table) ? db.all(`SELECT count(*) AS n FROM ${table}`)[0].n : 0);
    expect(
      ["repair_orders", "inventory_stock_movements", "customer_sales", "customer_sale_items", "invoices", "vehicles"].map((t) => [t, rows(t)]),
    ).toEqual([
      ["repair_orders", 0],
      ["inventory_stock_movements", 0],
      ["customer_sales", 0],
      ["customer_sale_items", 0],
      ["invoices", 0],
      ["vehicles", 0],
    ]);
    expect(db.all("SELECT count(*) AS n FROM customers")).toEqual([{ n: 1 }]);
  });
});

describe("appointments in History", () => {
  const history = async (service: LocalService) =>
    ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "service_appointment").reverse();
  const undo = (service: LocalService, id: string) => mutate(service, "activity.reverse", { id });

  it("record each change with the desktop app as change source, and undo a creation, an edit and a deletion", async () => {
    const { service, staffId } = await scheduleFile();
    const created = await book(service, staffId, "09:00", "10:00", { customerName: "History Check" });
    await book(service, staffId, "10:00", "11:00", { id: created.publicId, expectedVersion: await versionOf(service, "serviceAppointments.getServiceAppointment", created.publicId), customerName: "History Check", notes: "Moved" });
    await mutate(service, "serviceAppointments.deleteServiceAppointment", { id: created.publicId });

    const [create, edit, remove] = await history(service);
    expect([create, edit, remove].map((e) => [e.action, e.entityId, e.changeSource, e.reversible])).toEqual([
      ["create", created.publicId, "desktop", true],
      ["update", created.publicId, "desktop", true],
      ["delete", created.publicId, "desktop", true],
    ]);

    expect(await undo(service, remove.id)).toEqual({ reversed: true });
    expect(await call(service, "serviceAppointments.getServiceAppointment", { id: created.publicId })).toMatchObject({
      scheduledStart: `${MONDAY}T10:00`,
      notes: "Moved",
    });
    expect(await undo(service, edit.id)).toEqual({ reversed: true });
    expect(await call(service, "serviceAppointments.getServiceAppointment", { id: created.publicId })).toMatchObject({
      scheduledStart: `${MONDAY}T09:00`,
      notes: null,
    });
    expect(await undo(service, create.id)).toEqual({ reversed: true });
    expect(await call(service, "serviceAppointments.listServiceAppointments")).toEqual([]);
    expect((await history(service)).filter((e) => e.action === "reverse").map((e) => e.changeSource)).toEqual([
      "desktop",
      "desktop",
      "desktop",
    ]);
  });

  it("refuse to undo a deletion whose time the staff member has been booked for since", async () => {
    const { service, staffId } = await scheduleFile();
    const first = await book(service, staffId, "09:00", "10:00", { customerName: "Deleted" });
    await mutate(service, "serviceAppointments.deleteServiceAppointment", { id: first.publicId });
    await book(service, staffId, "09:30", "10:30", { customerName: "Booked since" });

    const [, remove] = await history(service);
    await expect(undo(service, remove.id)).rejects.toMatchObject({ code: "SLOT_TAKEN" });
    expect((await call(service, "serviceAppointments.listServiceAppointments")).map((a: any) => a.customerName)).toEqual([
      "Booked since",
    ]);
    expect((await history(service)).find((e) => e.id === remove.id)).toMatchObject({ reversedAt: null });
  });
});

describe("the appointment flow on the internal schedule", () => {
  it("blocks time with a closure, frees it when the closure moves, and books with the staff member's own duration", async () => {
    const { service, staffId, serviceId, locationId } = await scheduleFile();
    await mutate(service, "personnel.upsertPersonnel", {
      id: staffId,
      expectedVersion: await versionOf(service, "personnel.listPersonnel", staffId),
      firstName: "Alex",
      lastName: "Professional",
      employmentType: "full_time",
      employmentStatus: "active",
      locationId,
      workingHours: Object.fromEntries(Object.keys(ALL_WEEK).map((day) => [day, { open: true, from: "08:00", to: "20:00" }])),
      bookableServiceIds: [serviceId],
      bookableServiceOverrides: { [serviceId]: { durationMinutes: 75, price: 55 } },
    });
    await saveSchedule(service, { slotMinutes: 30, backToBack: "off" });
    const topicSlots = () => slotsOn(service, staffId, { serviceId });
    const { durationMinutes } = await call(service, "serviceAppointments.getAvailableSlots", { staffId, serviceId, from: MONDAY, to: MONDAY });
    expect(durationMinutes).toBe(75);
    expect((await topicSlots()).at(-1)).toBe("18:30"); // 75 minutes still fit before 20:00

    const closure = await mutate(service, "staffAvailability.upsertStaffAvailability", {
      personnelIds: [staffId], kind: "off", startDate: MONDAY, startTime: "09:00", endTime: "10:00",
    });
    expect(closure.id).toMatch(/^SAV-/);
    expect(await topicSlots()).not.toContain("09:00");
    expect(await topicSlots()).not.toContain("08:00"); // 08:00 + 75 minutes runs into the closure

    await mutate(service, "staffAvailability.upsertStaffAvailability", {
      id: closure.id, expectedVersion: closure.version, personnelIds: [staffId], kind: "off", startDate: MONDAY, startTime: "12:00", endTime: "13:00",
    });
    expect(await topicSlots()).toContain("09:00");
    expect(await topicSlots()).not.toContain("12:00");

    // The appointment dialog sends the staff member's duration and price for the topic.
    const booked = await book(service, staffId, "09:00", "10:15", {
      serviceId,
      durationMinutes: 75,
      totalPrice: 55,
      customerName: "Universal Client",
      customerPhone: "+306900000001",
    });
    expect(booked).toMatchObject({ durationMinutes: 75, totalPrice: 55, locationId, vehicleId: null });

    const page = await call(service, "pageData.getAppointmentsPageData");
    expect(page.appointments.map((a: any) => [a.publicId, a.source])).toEqual([[booked.publicId, "internal"]]);
    expect(page.metrics).toEqual({ totalAppointments: 1, openAppointments: 1, upcomingThisWeek: 0 }); // 2030 is not this week
  });

  it("counts this calendar week's open appointments, from the window's first weekday, and lists the customers to book", async () => {
    const { service, staffId } = await scheduleFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "UTC" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-07-24T12:00:00Z")); // Wednesday
    try {
      const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Weekly Customer", country: "GRC" });
      const at = (date: string) => ({ scheduledStart: `${date}T09:00`, scheduledEnd: `${date}T10:00` });
      await book(service, staffId, "", "", { ...at(MONDAY), customerId: customer.publicId }); // earlier this week: still counts
      await book(service, staffId, "", "", at("2030-07-28")); // Sunday
      await book(service, staffId, "", "", at("2030-07-29")); // next Monday
      await book(service, staffId, "", "", { ...at("2030-07-25"), status: "cancelled" });

      const page = await call(service, "pageData.getAppointmentsPageData");
      // A week from Monday unless the window says otherwise; the cancelled one is no longer open.
      expect(page.metrics).toEqual({ totalAppointments: 4, openAppointments: 3, upcomingThisWeek: 2 });
      expect(page.customers).toEqual([expect.objectContaining({ id: customer.publicId, fullName: "Weekly Customer" })]);
      // A week from Sunday ends on Saturday; the Vehicles tile counts the same week.
      expect((await call(service, "pageData.getAppointmentsPageData", { weekStartsOn: 0 })).metrics.upcomingThisWeek).toBe(1);
      expect((await call(service, "pageData.getVehiclesPageData", { weekStartsOn: 0 })).metrics.upcomingThisWeek).toBe(1);
      expect((await call(service, "pageData.getVehiclesPageData")).metrics.upcomingThisWeek).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("appointments on the calendar", () => {
  it("show as read-only entries linking to the schedule", async () => {
    const { service, staffId } = await scheduleFile();
    const booked = await book(service, staffId, "09:00", "10:00", { customerName: "Calendar Client", notes: "Bring the form" });

    const { events } = await call(service, "calendar.listCalendarPageData", { from: MONDAY, to: "2030-07-23" });
    expect(events.filter((event: any) => event.recordTable === "serviceAppointments")).toEqual([
      expect.objectContaining({
        id: `service-appointment:${booked.publicId}`,
        calendarId: "appointments",
        label: "Appointment",
        title: "Calendar Client",
        start: `${MONDAY}T09:00`,
        end: `${MONDAY}T10:00`,
        allDay: false,
        editable: false,
        source: "operation",
        recordId: booked.publicId,
        link: { to: "appointments" },
        status: "scheduled",
        description: "Bring the form",
      }),
    ]);
  });
});

describe("the schedule settings", () => {
  it("keep only the schedule's own rules: fields they don't know are not stored", async () => {
    const { service, path } = await freshBusinessFile();

    await saveSchedule(service, {
      slotMinutes: 45,
      enabled: true,
      token: "public-page-token",
      template: "bold",
      accentColor: "#7c3aed",
      languages: ["el", "en"],
      homeUrl: "https://example.test",
      customerSelfManage: true,
      cancelNoticeHours: 24,
    });
    const settings = await call(service, "settings.getSettings");
    expect(settings).not.toHaveProperty("booking");
    expect(Object.keys(settings.schedule).sort()).toEqual([
      "anchorMode",
      "backToBack",
      "bufferMinutes",
      "closures",
      "durationMode",
      "hours",
      "recurringClosures",
      "slotMinutes",
      "specialHours",
    ]);
    expect(settings.schedule.slotMinutes).toBe(45);
    const [{ data }] = (await inspect(path)).all("SELECT data FROM settings");
    expect(data).not.toMatch(/booking|token|template|accentColor|languages|homeUrl|customerSelfManage|cancelNoticeHours/);
  });
});
