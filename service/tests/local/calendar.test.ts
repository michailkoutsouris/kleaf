// The calendar on a business file, through the local service's dispatch.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { changeSettings, freshBusinessFile, inspect } from "./helpers";

type Projection = {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  color?: string;
  editable: boolean;
  source: "operation" | "custom";
  recordId?: string;
  version?: number;
};
type PageData = {
  calendars: { id: string; title: string; color: string; defaultVisible: boolean }[];
  events: Projection[];
  metrics: { totalEvents: number; customEvents: number; operationEvents: number };
};

const write = (service: LocalService, name: string, args: Record<string, unknown>) =>
  service.dispatch(name, { clientMutationId: crypto.randomUUID(), ...args }, "desktop") as Promise<any>;
const page = (service: LocalService, args: Record<string, unknown> = {}) =>
  service.dispatch("calendar.listCalendarPageData", args, "desktop") as Promise<PageData>;

describe("custom events", () => {
  it("round-trip their title, colour and calendar through the projection, and are deleted", async () => {
    const { service } = await freshBusinessFile();
    const event = await write(service, "calendar.upsertCalendarEvent", {
      title: "Team meeting",
      startAt: "2026-07-01T09:00:00.000Z",
      endAt: "2026-07-01T10:00:00.000Z",
      calendarId: "custom",
      color: "#112233",
    });
    expect(event).toMatchObject({ color: "#112233", calendarId: "custom", version: 1 });
    expect(event.id).toMatch(/^CAL-/);

    let data = await page(service);
    expect(data.calendars.map((c) => c.id)).toEqual(expect.arrayContaining(["sales", "vehicles", "custom"]));
    expect(data.events.find((e) => e.recordId === event.id)).toMatchObject({
      title: "Team meeting",
      source: "custom",
      editable: true,
      color: "#112233",
      calendarId: "custom",
      start: "2026-07-01T09:00:00.000Z",
    });

    const edited = await write(service, "calendar.upsertCalendarEvent", {
      id: event.id,
      title: "Team sync",
      startAt: "2026-07-01T09:00:00.000Z",
      calendarId: "custom",
      expectedVersion: 1,
    });
    expect(edited).toMatchObject({ title: "Team sync", version: 2 });

    expect(await write(service, "calendar.deleteCalendarEvent", { id: event.id })).toEqual({ id: event.id });
    data = await page(service);
    expect(data.events.some((e) => e.recordId === event.id)).toBe(false);
  });
});

describe("an event's times", () => {
  it("are on the business's clock when they name no time zone, and read back as moments", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "Europe/Athens" });
    const event = await write(service, "calendar.upsertCalendarEvent", { title: "Call", startAt: "2026-07-01T09:00", endAt: "2026-07-01T09:30" });
    expect(event).toMatchObject({ startAt: "2026-07-01T06:00:00.000Z", endAt: "2026-07-01T06:30:00.000Z", allDay: false });
    expect(await service.dispatch("calendar.getCalendarEvent", { id: event.id }, "desktop")).toEqual(event);
    expect(await service.dispatch("calendar.getCalendarEvent", { id: "CAL-NONE0000" }, "desktop")).toBeNull();
    await expect(write(service, "calendar.upsertCalendarEvent", { title: "Call", startAt: "tomorrow" })).rejects.toMatchObject({ status: 400 });
  });

  it("are found by whole days, the last one included, when the period is of dates", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "Europe/Athens" });
    // Just after midnight in Athens, still the day before in UTC.
    await write(service, "calendar.upsertCalendarEvent", { title: "Early", startAt: "2026-07-02T00:30", endAt: "2026-07-02T01:00" });
    await write(service, "calendar.upsertCalendarEvent", { title: "Late", startAt: "2026-07-03T21:00", endAt: "2026-07-03T22:00" });
    await write(service, "calendar.upsertCalendarEvent", { title: "Fair", startAt: "2026-07-04", endAt: "2026-07-06", allDay: true });
    const titles = async (from: string, to: string) => (await page(service, { from, to })).events.map(({ title }) => title);
    expect(await titles("2026-07-01", "2026-07-01")).toEqual([]);
    expect(await titles("2026-07-02", "2026-07-03")).toEqual(["Early", "Late"]);
    expect(await titles("2026-07-05", "2026-07-05")).toEqual(["Fair"]);
    // An all-day event ends on the day after its last.
    expect(await titles("2026-07-06", "2026-07-07")).toEqual([]);
    // Nor is one that ends at midnight on the day that starts then; one that only starts then is.
    await write(service, "calendar.upsertCalendarEvent", { title: "Dinner", startAt: "2026-07-07T20:00", endAt: "2026-07-08T00:00" });
    await write(service, "calendar.upsertCalendarEvent", { title: "Alarm", startAt: "2026-07-09T00:00", endAt: "2026-07-09T00:00" });
    expect(await titles("2026-07-07", "2026-07-07")).toEqual(["Dinner"]);
    expect(await titles("2026-07-08", "2026-07-08")).toEqual([]);
    expect(await titles("2026-07-09", "2026-07-09")).toEqual(["Alarm"]);
    // Moments, as the window's month asks, are taken as they are.
    expect(await titles("2026-07-01T21:00:00.000Z", "2026-07-02T21:00:00.000Z")).toEqual(["Early"]);
  });
});

describe("the projection of other modules", () => {
  it("shows a customer's last purchase date on the Customers calendar", async () => {
    const { service, path } = await freshBusinessFile();
    const customer = (await write(service, "customers.upsertCustomer", { fullName: "Jane Doe", country: "GR" })) as {
      publicId: string;
    };
    // A customer with no purchase has no day on the calendar.
    expect((await page(service)).events.filter((e) => e.recordId === customer.publicId)).toEqual([]);
    // Customer sales keep this date; here it is set directly.
    (await inspect(path, { writable: true })).run("UPDATE customers SET last_purchase_date = '2026-05-02'");

    const data = await page(service);
    expect(data.events.filter((e) => e.recordId === customer.publicId)).toEqual([
      expect.objectContaining({
        id: `customer:${customer.publicId}:last-purchase`,
        calendarId: "customers",
        label: "Last purchase",
        title: "Jane Doe",
        link: { to: "customer", id: customer.publicId },
        start: "2026-05-02",
        source: "operation",
        editable: false,
      }),
    ]);
    expect(data.metrics).toMatchObject({ totalEvents: 1, operationEvents: 1, customEvents: 0 });
  });

  it("shows a customer sale on the Sales calendar with its amount", async () => {
    const { service } = await freshBusinessFile();
    await write(service, "locations.upsertLocation", { name: "HQ", type: "office" });
    const customer = await write(service, "customers.upsertCustomer", { fullName: "Jane Doe", country: "GR" });
    const consulting = await write(service, "catalog.upsertCatalogItem", {
      customName: "Consulting",
      itemType: "service",
      defaultPrice: 250,
      manualTemplate: { templateName: "Consulting" },
    });
    await write(service, "customerSales.upsertCustomerSale", {
      id: "SAL-CAL00001",
      customerId: customer.publicId,
      date: "2026-07-10",
      paymentMethod: "cash",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 250 }],
    });

    expect((await page(service)).events.filter((e) => e.calendarId === "sales")).toEqual([
      expect.objectContaining({
        id: "customer-sale:SAL-CAL00001",
        label: "Sale",
        title: "Jane Doe",
        link: { to: "sales" },
        start: "2026-07-10",
        source: "operation",
        editable: false,
        recordId: "SAL-CAL00001",
        amount: 250,
      }),
    ]);
  });

  it("shows a live register closure on the Register Closure calendar with its declared total", async () => {
    const { service } = await freshBusinessFile();
    await write(service, "locations.upsertLocation", { name: "HQ", type: "store" });
    const closure = { date: "2026-07-10", cashSales: 30, cardSales: 50, totalSales: 80, closingCash: 130 };
    await write(service, "registerClosures.upsertRegisterClosure", { ...closure, id: "RCL-CAL00001" });
    await write(service, "registerClosures.upsertRegisterClosure", { ...closure, date: "2026-07-11", id: "RCL-CAL00002" });
    await write(service, "registerClosures.deleteRegisterClosure", { id: "RCL-CAL00002" });

    expect((await page(service)).events.filter((e) => e.calendarId === "register-closure")).toEqual([
      expect.objectContaining({
        id: "register-closure:RCL-CAL00001",
        label: "Register closure",
        title: "",
        link: { to: "registerClosures" },
        start: "2026-07-10",
        allDay: true,
        source: "operation",
        editable: false,
        recordId: "RCL-CAL00001",
        amount: 80,
      }),
    ]);
  });

  it("shows a live booking's stay on the Accommodation calendar, from check-in to check-out", async () => {
    const { service } = await freshBusinessFile();
    const stay = { guestName: "Ann Guest", propertyName: "Sea View", checkInDate: "2026-08-01", checkOutDate: "2026-08-05", totalPrice: 400, touristTax: 8 };
    await write(service, "bookings.upsertBooking", { ...stay, id: "BKG-CAL00001" });
    await write(service, "bookings.upsertBooking", { ...stay, id: "BKG-CAL00002" });
    await write(service, "bookings.deleteBooking", { id: "BKG-CAL00002" });
    // A cancelled booking no longer holds its dates; a no-show still does.
    await write(service, "bookings.upsertBooking", { ...stay, id: "BKG-CAL00003", bookingStatus: "cancelled" });

    expect((await page(service)).events.filter((e) => e.calendarId === "accommodation")).toEqual([
      expect.objectContaining({
        id: "booking:BKG-CAL00001",
        label: "Booking",
        title: "Ann Guest",
        start: "2026-08-01",
        end: "2026-08-05",
        allDay: true,
        source: "operation",
        editable: false,
        recordId: "BKG-CAL00001",
        link: { to: "bookings" },
        status: "confirmed",
        description: "Sea View",
        amount: 400,
      }),
    ]);
  });

  it("shows a live rental's period and a live listing's dates on the Vehicles calendar", async () => {
    const { service } = await freshBusinessFile();
    await write(service, "locations.upsertLocation", { name: "Lot", type: "site" });
    const customer = await write(service, "customers.upsertCustomer", { fullName: "Renter", country: "GRC" });
    const fleet = await write(service, "vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678" });
    const stock = await write(service, "vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4" });
    const rentalArgs = { vehicleId: fleet.id, customerId: customer.publicId, pickupAt: "2026-08-01T09:00", expectedReturnAt: "2026-08-03T09:00", dailyRate: 40 };
    const rental = await write(service, "rentalAgreements.upsertRentalAgreement", rentalArgs);
    const deleted = await write(service, "rentalAgreements.upsertRentalAgreement", rentalArgs);
    await write(service, "rentalAgreements.deleteRentalAgreement", { id: deleted.id });
    // A cancelled rental no longer holds its dates on the calendar.
    await write(service, "rentalAgreements.upsertRentalAgreement", { ...rentalArgs, agreementStatus: "cancelled" });
    const listing = await write(service, "vehicleSalesListings.upsertVehicleSalesListing", {
      vehicleId: stock.id,
      listingStatus: "draft",
      acquisitionDate: "2026-07-20",
      acquisitionCost: 8000,
      askingPrice: 11000,
    });

    expect((await page(service)).events.filter((e) => e.calendarId === "vehicles")).toEqual([
      expect.objectContaining({
        id: `vehicle-listing:${listing.id}:acquisition`,
        label: "Acquired",
        title: "Audi A4",
        start: "2026-07-20",
        allDay: true,
        recordId: listing.id,
        // A listing opens the Listings tab of Vehicles (it once opened Rentals).
        link: { to: "listings" },
        status: "draft",
        amount: 8000,
      }),
      expect.objectContaining({
        id: `rental-agreement:${rental.id}`,
        label: "Rental",
        title: "Fiat 500",
        start: "2026-08-01T09:00",
        end: "2026-08-03T09:00",
        allDay: false,
        editable: false,
        source: "operation",
        recordId: rental.id,
        link: { to: "rentals" },
        status: "reserved",
        amount: 80,
      }),
    ]);
  });

  it("hides cancelled and no-show appointments on the Appointments calendar", async () => {
    const { service } = await freshBusinessFile();
    await write(service, "locations.upsertLocation", { name: "Bay 1", type: "site" });
    const scheduled = await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "Scheduled Guest",
      scheduledStart: "2026-08-02T10:00",
      scheduledEnd: "2026-08-02T11:00",
      status: "scheduled",
    });
    await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "Cancelled Guest",
      scheduledStart: "2026-08-02T12:00",
      scheduledEnd: "2026-08-02T13:00",
      status: "cancelled",
    });
    await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "No Show Guest",
      scheduledStart: "2026-08-02T14:00",
      scheduledEnd: "2026-08-02T15:00",
      status: "no_show",
    });
    expect((await page(service)).events.filter((e) => e.calendarId === "appointments").map((e) => e.recordId)).toEqual([scheduled.id]);
  });
});

describe("local calendars", () => {
  it("are created by an event with a new calendar title, and the event lands on it", async () => {
    const { service } = await freshBusinessFile();
    const event = await write(service, "calendar.upsertCalendarEvent", {
      title: "Holiday",
      startAt: "2026-07-04",
      allDay: true,
      newCalendarTitle: "Company",
      newCalendarColor: "#445566",
    });
    expect(event.calendarId).toMatch(/^CLS-/);

    const data = await page(service);
    expect(data.calendars.find((c) => c.id === event.calendarId)).toMatchObject({
      title: "Company",
      color: "#445566",
      defaultVisible: true,
    });
    expect(data.events.find((e) => e.recordId === event.id)?.calendarId).toBe(event.calendarId);
  });

  it("are added, edited (title, colour, default visibility) and deleted once no event is on them", async () => {
    const { service } = await freshBusinessFile();
    const added = await write(service, "calendar.upsertCalendar", { title: "Workshop", color: "#0f766e" });
    expect(added).toMatchObject({ title: "Workshop", color: "#0f766e", defaultVisible: true, version: 1 });
    expect(added.id).toMatch(/^CLS-/);

    const edited = await write(service, "calendar.upsertCalendar", {
      id: added.id,
      title: "Garage",
      color: "#1d4ed8",
      defaultVisible: false,
      expectedVersion: 1,
    });
    expect(edited).toMatchObject({ id: added.id, title: "Garage", color: "#1d4ed8", defaultVisible: false, version: 2 });
    expect((await page(service)).calendars.find((c) => c.id === added.id)).toMatchObject({
      title: "Garage",
      color: "#1d4ed8",
      defaultVisible: false,
    });

    const event = await write(service, "calendar.upsertCalendarEvent", {
      title: "Lift inspection",
      startAt: "2026-07-08",
      allDay: true,
      calendarId: added.id,
    });
    await expect(write(service, "calendar.deleteCalendar", { id: added.id })).rejects.toMatchObject({
      code: "DELETE_BLOCKED",
      details: { manual: [{ key: "events", count: 1 }] },
    });

    await write(service, "calendar.deleteCalendarEvent", { id: event.id });
    expect(await write(service, "calendar.deleteCalendar", { id: added.id })).toEqual({ id: added.id });
    expect((await page(service)).calendars.some((c) => c.id === added.id)).toBe(false);
    await expect(
      write(service, "calendar.upsertCalendarEvent", { title: "Late", startAt: "2026-07-09", calendarId: added.id }),
    ).rejects.toMatchObject({ status: 404, message: "Calendar not found" });
  });
});

describe("recurring events", () => {
  it("expand into their occurrences in the projection, and the recurring master is not editable", async () => {
    const { service } = await freshBusinessFile();
    const master = await write(service, "calendar.upsertCalendarEvent", {
      title: "Standup",
      startAt: "2026-07-06T08:00:00.000Z",
      recurrence: { frequency: "weekly", interval: 1, count: 3 },
    });
    const data = await page(service, { from: "2026-06-01", to: "2026-09-01" });
    const occurrences = data.events.filter((e) => e.recordId === master.id);
    expect(occurrences.map((e) => e.start)).toEqual([
      "2026-07-06T08:00:00.000Z",
      "2026-07-13T08:00:00.000Z",
      "2026-07-20T08:00:00.000Z",
    ]);
    expect(occurrences.every((e) => !e.editable)).toBe(true);
  });

  it("last as long each time as the first", async () => {
    const { service } = await freshBusinessFile();
    const master = await write(service, "calendar.upsertCalendarEvent", {
      title: "Stand-up", startAt: "2026-07-06T08:00:00.000Z", endAt: "2026-07-06T08:15:00.000Z",
      recurrence: { frequency: "daily", interval: 1, count: 2 },
    });
    const { events } = await page(service, { from: "2026-07-06", to: "2026-07-08" });
    expect(events.filter((e) => e.recordId === master.id)).toMatchObject([{ end: "2026-07-06T08:15:00.000Z" }, { end: "2026-07-07T08:15:00.000Z" }]);
  });

  it("keep a month-end start at month end, and repeat on their end date", async () => {
    const { service } = await freshBusinessFile();
    const rent = await write(service, "calendar.upsertCalendarEvent", {
      title: "Rent", startAt: "2026-01-31", allDay: true,
      recurrence: { frequency: "monthly", interval: 1, count: 3 },
    });
    const review = await write(service, "calendar.upsertCalendarEvent", {
      title: "Review", startAt: new Date(2026, 6, 6, 9).toISOString(),
      recurrence: { frequency: "weekly", interval: 1, until: "2026-07-13" },
    });
    const data = await page(service, { from: "2026-01-01", to: "2026-09-01" });
    const starts = (id: string) => data.events.filter((e) => e.recordId === id).map((e) => e.start);
    expect(starts(rent.id)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(starts(review.id)).toEqual([new Date(2026, 6, 6, 9).toISOString(), new Date(2026, 6, 13, 9).toISOString()]);
  });

  it("honour weekly weekdays and expand timed recurrences in the business time zone across DST", async () => {
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: "America/New_York" });

    // Mon 2026-03-02 19:00 EST = 2026-03-03T00:00:00Z (already Tuesday in UTC/Europe, still Monday in New York).
    // Weekly Mon & Wed (weekdays: [1, 3]) across the 2026-03-08 US spring-forward (EST -05:00 -> EDT -04:00).
    const master = await write(service, "calendar.upsertCalendarEvent", {
      title: "Evening shift",
      startAt: "2026-03-03T00:00:00.000Z",
      recurrence: { frequency: "weekly", interval: 1, weekdays: [1, 3], count: 4 },
    });
    expect(master.recurrence).toEqual({ frequency: "weekly", interval: 1, weekdays: [1, 3], count: 4 });

    const data = await page(service, { from: "2026-03-01", to: "2026-04-01" });
    const starts = data.events.filter((e) => e.recordId === master.id).map((e) => e.start);
    expect(starts).toEqual([
      "2026-03-03T00:00:00.000Z", // Mon Mar 2 19:00 EST
      "2026-03-05T00:00:00.000Z", // Wed Mar 4 19:00 EST
      "2026-03-09T23:00:00.000Z", // Mon Mar 9 19:00 EDT (DST shifted)
      "2026-03-11T23:00:00.000Z", // Wed Mar 11 19:00 EDT
    ]);
  });

  it("hides cancelled and no-show appointments on the Appointments calendar", async () => {
    const { service } = await freshBusinessFile();
    await write(service, "locations.upsertLocation", { name: "Bay 1", type: "site" });
    const scheduled = await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "Scheduled Guest",
      scheduledStart: "2026-08-02T10:00",
      scheduledEnd: "2026-08-02T11:00",
      status: "scheduled",
    });
    await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "Cancelled Guest",
      scheduledStart: "2026-08-02T12:00",
      scheduledEnd: "2026-08-02T13:00",
      status: "cancelled",
    });
    await write(service, "serviceAppointments.upsertServiceAppointment", {
      customerName: "No Show Guest",
      scheduledStart: "2026-08-02T14:00",
      scheduledEnd: "2026-08-02T15:00",
      status: "no_show",
    });
    expect((await page(service)).events.filter((e) => e.calendarId === "appointments").map((e) => e.recordId)).toEqual([scheduled.id]);
  });
});

describe("calendar changes in History", () => {
  type Entry = { id: string; action: string; entityType: string; entityId: string; changeSource: string; reversible: boolean };
  const history = async (service: LocalService) =>
    ((await service.dispatch("activity.list", {}, "desktop")) as { entries: Entry[] }).entries.slice().reverse(); // oldest first
  const undo = (service: LocalService, id: string) =>
    service.dispatch("activity.reverse", { id, clientMutationId: crypto.randomUUID() }, "desktop");

  it("show the desktop app as their source, and undoing edits, deletions and creations of events restores what was there", async () => {
    const { service } = await freshBusinessFile();
    const event = await write(service, "calendar.upsertCalendarEvent", {
      title: "Holiday",
      startAt: "2026-07-04",
      allDay: true,
      newCalendarTitle: "Company",
    });
    await write(service, "calendar.upsertCalendarEvent", {
      id: event.id,
      expectedVersion: 1,
      title: "Company holiday",
      startAt: "2026-07-04",
      allDay: true,
      calendarId: event.calendarId,
    });
    await write(service, "calendar.deleteCalendarEvent", { id: event.id });

    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.entityType, e.entityId, e.changeSource, e.reversible])).toEqual([
      ["create", "calendar_source", event.calendarId, "desktop", true],
      ["create", "calendar_event", event.id, "desktop", true],
      ["update", "calendar_event", event.id, "desktop", true],
      ["delete", "calendar_event", event.id, "desktop", true],
    ]);
    const find = async () => (await page(service)).events.find((e) => e.recordId === event.id);

    expect(await undo(service, entries[3].id)).toEqual({ reversed: true });
    expect(await find()).toMatchObject({ title: "Company holiday", calendarId: event.calendarId });
    expect(await undo(service, entries[2].id)).toEqual({ reversed: true });
    expect(await find()).toMatchObject({ title: "Holiday" });

    // The calendar's creation is not undone while an event is on it.
    expect(await undo(service, entries[0].id)).toEqual({
      reversed: false,
      reason: "blocked",
      blockers: [{ label: "Calendar event", count: 1 }],
    });
    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect(await find()).toBeUndefined();
    expect(await undo(service, entries[0].id)).toEqual({ reversed: true });
    expect((await page(service)).calendars.some((c) => c.id === event.calendarId)).toBe(false);
  });

  it("undo a local calendar's edit and deletion", async () => {
    const { service } = await freshBusinessFile();
    const calendar = await write(service, "calendar.upsertCalendar", { title: "Workshop", color: "#0f766e" });
    await write(service, "calendar.upsertCalendar", { id: calendar.id, expectedVersion: calendar.version, title: "Garage", color: "#1d4ed8", defaultVisible: false });
    await write(service, "calendar.deleteCalendar", { id: calendar.id });
    const entries = await history(service);
    expect(entries.map((e) => [e.action, e.entityType, e.changeSource])).toEqual([
      ["create", "calendar_source", "desktop"],
      ["update", "calendar_source", "desktop"],
      ["delete", "calendar_source", "desktop"],
    ]);

    expect(await undo(service, entries[2].id)).toEqual({ reversed: true });
    expect(await undo(service, entries[1].id)).toEqual({ reversed: true });
    expect((await page(service)).calendars.find((c) => c.id === calendar.id)).toEqual({
      id: calendar.id,
      title: "Workshop",
      color: "#0f766e",
      defaultVisible: true,
      version: 5,
    });
  });
});

describe("an event whose local calendar is gone", () => {
  it("shows on Custom Events, e.g. after undoing its deletion once the calendar was deleted", async () => {
    const { service } = await freshBusinessFile();
    const event = await write(service, "calendar.upsertCalendarEvent", {
      title: "Lift inspection",
      startAt: "2026-07-08",
      allDay: true,
      newCalendarTitle: "Workshop",
    });
    await write(service, "calendar.deleteCalendarEvent", { id: event.id });
    await write(service, "calendar.deleteCalendar", { id: event.calendarId });
    const { entries } = (await service.dispatch("activity.list", {}, "desktop")) as {
      entries: { id: string; action: string; entityType: string }[];
    };
    const eventDeletion = entries.find((e) => e.action === "delete" && e.entityType === "calendar_event")!;
    await service.dispatch("activity.reverse", { id: eventDeletion.id, clientMutationId: crypto.randomUUID() }, "desktop");

    expect((await page(service)).events.find((e) => e.recordId === event.id)?.calendarId).toBe("custom");
  });
});
