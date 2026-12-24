import { describe, expect, it } from "vitest";

import { appointmentClashes, isLateRental, rentalClashes, repairOrderClashes, shiftClashes, stayClashes } from "./double-bookings";
import type { AppointmentStatus, BookingStatus, RentalStatus, RepairOrderStatus } from "./vocabularies";

const TODAY = "2026-12-24";
const ids = (records: ReadonlyArray<{ publicId?: string; id?: string }>) => records.map((one) => one.publicId ?? one.id);

const rental = (publicId: string, pickupAt: string, expectedReturnAt: string, more: { agreementStatus?: RentalStatus; vehicleId?: string; actualReturnAt?: string } = {}) => ({
  publicId, vehicleId: "VEH-1", agreementStatus: "reserved" as RentalStatus, pickupAt, expectedReturnAt, ...more,
});
const order = (publicId: string, openedAt: string | null, status: RepairOrderStatus = "in_progress", vehicleId = "VEH-1") => ({ publicId, vehicleId, status, openedAt });

describe("two rentals of a vehicle", () => {
  const clashing = (mine: ReturnType<typeof rental>, ...rentals: Array<ReturnType<typeof rental>>) => ids(rentalClashes(mine, { rentals, orders: [] }, TODAY).rentals);

  it("clash when they share days, and not when one starts the day the other ends", () => {
    const there = rental("RNT-1", "2026-12-28", "2027-01-02");
    expect(clashing(rental("RNT-2", "2027-01-01", "2027-01-03"), there)).toEqual(["RNT-1"]);
    expect(clashing(rental("RNT-2", "2027-01-02", "2027-01-03"), there)).toEqual([]);
    expect(clashing(rental("RNT-2", "2026-12-26T10:00", "2026-12-28T10:00"), there)).toEqual([]); // no hour on the other: its day decides
    expect(clashing(rental("RNT-2", "2027-01-01", "2027-01-03", { vehicleId: "VEH-2" }), there)).toEqual([]);
  });

  it("compare the hours of a same-day turnaround when both have them", () => {
    const there = rental("RNT-1", "2026-12-26T10:00", "2026-12-28T18:00");
    expect(clashing(rental("RNT-2", "2026-12-28T10:00", "2026-12-30T10:00"), there)).toEqual(["RNT-1"]);
    expect(clashing(rental("RNT-2", "2026-12-28T18:00", "2026-12-30T10:00"), there)).toEqual([]);
  });

  it("leave out itself, a cancelled one and a date not picked yet", () => {
    const there = rental("RNT-1", "2026-12-28", "2027-01-02");
    expect(clashing(there, there)).toEqual([]);
    expect(clashing(rental("RNT-2", "2026-12-28", "2027-01-02"), { ...there, agreementStatus: "cancelled" })).toEqual([]);
    expect(clashing(rental("RNT-2", "2026-12-28", "2027-01-02", { agreementStatus: "cancelled" }), there)).toEqual([]);
    expect(clashing(rental("RNT-2", "", "2027-01-02"), there)).toEqual([]);
  });

  it("count one that is late and still out through the end of today, and one that came back until it did", () => {
    const late = rental("RNT-1", "2026-12-10T10:00", "2026-12-20T10:00", { agreementStatus: "active" });
    expect(isLateRental(late, TODAY)).toBe(true);
    expect(clashing(rental("RNT-2", "2026-12-24T18:00", "2026-12-26T18:00"), late)).toEqual(["RNT-1"]);
    expect(clashing(rental("RNT-2", "2026-12-25T08:00", "2026-12-26T18:00"), late)).toEqual([]);

    const back = rental("RNT-1", "2026-12-10T10:00", "2026-12-30T10:00", { agreementStatus: "completed", actualReturnAt: "2026-12-24T09:00" });
    expect(isLateRental(back, "2027-01-05")).toBe(false);
    expect(clashing(rental("RNT-2", "2026-12-24T18:00", "2026-12-26T18:00"), back)).toEqual([]);
  });

  it("count one that is out with no return day as out from then on, and never as late", () => {
    const out = rental("RNT-1", "2026-12-24T09:00", "", { agreementStatus: "active" });
    expect(isLateRental(out, "2027-01-05")).toBe(false);
    expect(clashing(rental("RNT-2", "2027-03-01T08:00", "2027-03-02T08:00"), out)).toEqual(["RNT-1"]);
    expect(clashing(rental("RNT-2", "2026-12-20T08:00", "2026-12-24T08:00"), out)).toEqual([]);
    expect(clashing(rental("RNT-2", "2027-03-01T08:00", "2027-03-02T08:00"), { ...out, agreementStatus: "reserved" })).toEqual([]);
  });
});

describe("a vehicle in for repair", () => {
  it("is held from the day its order was opened until it is closed, whenever that is", () => {
    const orders = [order("ROR-1", "2026-12-20"), order("ROR-2", "2026-12-20", "completed"), order("ROR-3", "2026-12-20", "cancelled"), order("ROR-4", "2026-12-20", "draft", "VEH-2")];
    const held = (from: string, to: string) => ids(rentalClashes(rental("RNT-1", from, to), { rentals: [], orders }, TODAY).orders);
    expect(held("2027-03-01T10:00", "2027-03-04T10:00")).toEqual(["ROR-1"]);
    expect(held("2026-12-18T10:00", "2026-12-20T10:00")).toEqual([]); // back the day it was opened
    expect(held("2026-12-20T10:00", "2026-12-20T18:00")).toEqual(["ROR-1"]); // out and back that day
  });

  it("clashes with a rental on the day it is opened, not with one before or after", () => {
    const rentals = [
      rental("RNT-1", "2026-12-20T10:00", "2026-12-24T10:00"),
      rental("RNT-2", "2026-12-23T10:00", "2026-12-26T10:00"),
      rental("RNT-3", "2026-12-24T10:00", "2026-12-24T18:00"),
      rental("RNT-4", "2026-12-25T10:00", "2026-12-28T10:00"),
      rental("RNT-5", "2026-12-10T10:00", "2026-12-20T10:00", { agreementStatus: "overdue" }),
    ];
    const clashing = (status: RepairOrderStatus) => ids(repairOrderClashes(order("ROR-1", TODAY, status), { rentals, orders: [] }, TODAY).rentals);
    expect(clashing("estimate")).toEqual(["RNT-2", "RNT-3", "RNT-5"]);
    expect(clashing("completed")).toEqual([]);
  });

  it("has one open order at a time", () => {
    const orders = [order("ROR-1", "2026-12-20"), order("ROR-2", "2026-11-02", "invoiced"), order("ROR-3", "2027-02-01", "awaiting_parts")];
    expect(ids(repairOrderClashes(order("ROR-1", TODAY), { rentals: [], orders }, TODAY).orders)).toEqual(["ROR-3"]);
  });
});

describe("two appointments", () => {
  const visit = (publicId: string, start: string, end: string | null, more: { status?: AppointmentStatus; vehicleId?: string | null; bayLabel?: string | null; locationId?: string } = {}) => ({
    publicId, status: "scheduled" as AppointmentStatus, vehicleId: null, bayLabel: null, locationId: "LOC-1", scheduledStart: `2026-12-29T${start}`, scheduledEnd: end && `2026-12-29T${end}`, durationMinutes: 60, ...more,
  });
  const clashing = (mine: ReturnType<typeof visit>, ...appointments: Array<ReturnType<typeof visit>>) => {
    const { vehicle, bay } = appointmentClashes(mine, { appointments, rentals: [] }, TODAY);
    return { vehicle: ids(vehicle), bay: ids(bay) };
  };

  it("clash at the same time for one vehicle, and never for want of one", () => {
    const there = visit("APT-1", "10:00", "11:00", { vehicleId: "VEH-1" });
    expect(clashing(visit("APT-2", "10:30", null, { vehicleId: "VEH-1" }), there).vehicle).toEqual(["APT-1"]);
    expect(clashing(visit("APT-2", "11:00", "12:00", { vehicleId: "VEH-1" }), there).vehicle).toEqual([]);
    expect(clashing(visit("APT-2", "09:15", null, { vehicleId: "VEH-1" }), there).vehicle).toEqual(["APT-1"]); // with no end, its length
    expect(clashing(visit("APT-2", "10:30", "11:30", { vehicleId: "VEH-1" }), { ...there, status: "cancelled" }).vehicle).toEqual([]);
    expect(clashing(visit("APT-2", "10:30", "11:30", { vehicleId: "VEH-1", status: "no_show" }), there).vehicle).toEqual([]);
    expect(clashing(there, there).vehicle).toEqual([]);
    expect(clashing(visit("APT-2", "10:30", "11:30"), visit("APT-1", "10:00", "11:00"))).toEqual({ vehicle: [], bay: [] });
  });

  it("clash in one bay however it is written, at one location only", () => {
    const there = visit("APT-1", "10:00", "11:00", { bayLabel: "Ράμπα 1" });
    expect(clashing(visit("APT-2", "10:30", "11:30", { bayLabel: " ραμπα 1" }), there).bay).toEqual(["APT-1"]);
    expect(clashing(visit("APT-2", "10:30", "11:30", { bayLabel: "Ράμπα 1", locationId: "LOC-2" }), there).bay).toEqual([]);
    expect(clashing(visit("APT-2", "10:30", "11:30", { bayLabel: "Ράμπα 2" }), there).bay).toEqual([]);
  });

  it("find the vehicle out on rental", () => {
    const rentals = [rental("RNT-1", "2026-12-27T10:00", "2026-12-29T10:00")];
    const out = (start: string, vehicleId: string | null = "VEH-1") => ids(appointmentClashes(visit("APT-1", start, null, { vehicleId }), { appointments: [], rentals }, TODAY).rentals);
    expect(out("09:00")).toEqual(["RNT-1"]);
    expect(out("10:00")).toEqual([]);
    expect(out("09:00", null)).toEqual([]);
    // With no end it lasts as long as its type does, so a pickup before it is over counts.
    const pickup = [rental("RNT-2", "2026-12-29T11:00", "2026-12-31T10:00")];
    const during = (start: string, durationMinutes: number | null) => ids(appointmentClashes({ ...visit("APT-1", start, null, { vehicleId: "VEH-1" }), durationMinutes }, { appointments: [], rentals: pickup }, TODAY).rentals);
    expect(during("11:00", 30)).toEqual(["RNT-2"]);
    expect(during("10:45", 30)).toEqual(["RNT-2"]);
    expect(during("10:30", 30)).toEqual([]);
    expect(during("", 30)).toEqual([]);
  });
});

describe("two stays", () => {
  const stay = (id: string, checkInDate: string, checkOutDate: string, propertyName: string | null = "Sea view", bookingStatus: BookingStatus = "confirmed") => ({ id, checkInDate, checkOutDate, propertyName, bookingStatus });
  const clashing = (mine: ReturnType<typeof stay>, ...stays: Array<ReturnType<typeof stay>>) => ids(stayClashes(mine, stays));

  it("clash on a night at one place, and not when one leaves the day the other comes", () => {
    const there = stay("BKG-1", "2026-12-28", "2026-12-31");
    expect(clashing(stay("BKG-2", "2026-12-30", "2027-01-02", "sea VIEW "), there)).toEqual(["BKG-1"]);
    expect(clashing(stay("BKG-2", "2026-12-31", "2027-01-02"), there)).toEqual([]);
    expect(clashing(stay("BKG-2", "2026-12-30", "2027-01-02", "Garden"), there)).toEqual([]);
    expect(clashing(stay("BKG-2", "2026-12-30", "2027-01-02", null), { ...there, propertyName: "" })).toEqual(["BKG-1"]);
    expect(clashing(stay("BKG-2", "2026-12-30", "2027-01-02"), { ...there, bookingStatus: "cancelled" })).toEqual([]);
    expect(clashing(stay("BKG-2", "", "2027-01-02"), there)).toEqual([]);
    expect(clashing(there, there)).toEqual([]);
  });

  it("count one in and out on the same day as a night", () => {
    const day = stay("BKG-1", "2026-12-28", "2026-12-28");
    expect(clashing(stay("BKG-2", "2026-12-28", "2026-12-30"), day)).toEqual(["BKG-1"]);
    expect(clashing(stay("BKG-2", "2026-12-26", "2026-12-28"), day)).toEqual([]);
    expect(clashing({ ...day, id: "BKG-2" }, day)).toEqual(["BKG-1"]);
  });
});

describe("two shifts", () => {
  const shift = (id: string, date: string, startTime: string, endTime: string, personnelId = "PER-1") => ({ id, date, startTime, endTime, personnelId });

  it("clash for one person, also past midnight", () => {
    const night = shift("WSH-1", "2026-12-28", "22:00", "06:00");
    const clashing = (mine: ReturnType<typeof shift>) => ids(shiftClashes(mine, [night]));
    expect(clashing(shift("WSH-2", "2026-12-29", "05:00", "13:00"))).toEqual(["WSH-1"]);
    expect(clashing(shift("WSH-2", "2026-12-29", "06:00", "13:00"))).toEqual([]);
    expect(clashing(shift("WSH-2", "2026-12-28", "14:00", "22:00"))).toEqual([]);
    expect(clashing(shift("WSH-2", "2026-12-29", "05:00", "13:00", "PER-2"))).toEqual([]);
    expect(clashing(night)).toEqual([]);
  });
});
