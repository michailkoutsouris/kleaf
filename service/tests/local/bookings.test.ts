// Parity fixture ported from scripts/bookings-test.ts and the accommodation
// checks of scripts/pagedata-test.ts: accommodation bookings (BKG-) on a fresh
// business file through the local service's dispatch. The Greek climate fee is
// a per-stay tourist tax (`touristTax`), one amount per booking. The myDATA
// submission flags and their delete guard went with the tax-submission tables.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>) =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args });

const STAY = {
  platform: "airbnb",
  guestName: "John Guest",
  guestEmail: "john@guest.com",
  guestCountry: "gr",
  guestPhone: "+30 694 123 4567",
  checkInDate: "2026-08-01",
  checkOutDate: "2026-08-05",
  numNights: 4,
  numGuests: 2,
  totalPrice: 400,
  touristTax: 8,
  bookingDate: "2026-07-01",
};

describe("saving a booking", () => {
  it("stores the guest, the stay and its amounts, normalising the guest's country and phone", async () => {
    const { service } = await freshBusinessFile();
    const booking = await mutate(service, "bookings.upsertBooking", STAY);

    expect(booking.id).toMatch(/^BKG-/);
    expect(booking).toMatchObject({
      bookingStatus: "confirmed",
      guestCountry: "GRC",
      guestPhone: "+306941234567",
      totalPrice: 400,
      touristTax: 8,
      numNights: 4,
      // With no net amount given, the window reads the total as the host's earnings.
      netAmount: 400,
      platformBookingId: "",
    });
    expect(booking.id).toBe(booking.publicId);
  });

  it("keeps a booking's status and booking day when an edit does not name them", async () => {
    const { service } = await freshBusinessFile();
    const booking = await mutate(service, "bookings.upsertBooking", { ...STAY, bookingStatus: "cancelled" });
    const { bookingDate: _day, ...edit } = STAY;
    const edited = await mutate(service, "bookings.upsertBooking", { ...edit, id: booking.id, guestName: "Jane Guest", expectedVersion: booking.version });
    expect(edited).toMatchObject({ guestName: "Jane Guest", bookingStatus: "cancelled", bookingDate: "2026-07-01" });
  });

  it("refuses a guest country it does not know", async () => {
    const { service } = await freshBusinessFile();
    await expect(mutate(service, "bookings.upsertBooking", { ...STAY, guestCountry: "Wakanda" })).rejects.toMatchObject({
      status: 400,
      message: "Guest country is invalid",
    });
  });

  it("takes a platform from the booking platforms, direct included, and refuses one outside them", async () => {
    const { service } = await freshBusinessFile();
    expect(await mutate(service, "bookings.upsertBooking", { ...STAY, platform: "direct" })).toMatchObject({ platform: "direct" });
    await expect(mutate(service, "bookings.upsertBooking", { ...STAY, platform: "expedia" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("stores a booking saved without a platform as direct, so its own read saves back unchanged", async () => {
    const { service } = await freshBusinessFile();
    const { platform: _left, ...withoutPlatform } = STAY;
    const saved = await mutate(service, "bookings.upsertBooking", withoutPlatform);
    expect(saved.platform).toBe("direct");
    const read = await call(service, "bookings.getBooking", { id: saved.id });
    // As an agent sends a read back: JSON, nulls left out.
    const args = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(read))).filter(([, value]) => value !== null));
    expect(await mutate(service, "bookings.upsertBooking", { ...args, expectedVersion: read.version })).toMatchObject({ id: saved.id, platform: "direct" });
  });

  it("returns the same booking for a repeated client mutation id, writing no second row", async () => {
    const { service, path } = await freshBusinessFile();
    const first = await call(service, "bookings.upsertBooking", { ...STAY, clientMutationId: "b1" });
    const again = await call(service, "bookings.upsertBooking", { ...STAY, clientMutationId: "b1" });

    expect(again).toEqual(first);
    // The same id with other arguments is refused rather than replayed.
    await expect(call(service, "bookings.upsertBooking", { ...STAY, totalPrice: 999, clientMutationId: "b1" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(await call(service, "bookings.listBookings")).toEqual([expect.objectContaining({ id: first.id, totalPrice: 400 })]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM bookings")).toEqual([{ n: 1 }]);
  });

  it("keeps the tourist tax beside the total paid and the host's earnings, through an edit and a reload", async () => {
    const { service, path } = await freshBusinessFile();
    const created = await mutate(service, "bookings.upsertBooking", { ...STAY, netAmount: 352, guestServiceFee: 40.5 });
    await mutate(service, "bookings.upsertBooking", { ...STAY, id: created.id, expectedVersion: created.version, touristTax: 12.345, totalPrice: 450, netAmount: 400 });

    // Stored as given, rounded to the cent: nothing recomputes the total from the tax.
    expect(await call(service, "bookings.getBooking", { id: created.id })).toMatchObject({
      touristTax: 12.35,
      totalPrice: 450,
      netAmount: 400,
      numNights: 4,
    });
    const db = await inspect(path);
    expect(db.all("SELECT tourist_tax, total_price, net_amount FROM bookings")).toEqual([{ tourist_tax: 12.35, total_price: 450, net_amount: 400 }]);
    // A booking saved without one has none.
    const { touristTax: _none, ...noTax } = STAY;
    const untaxed = await mutate(service, "bookings.upsertBooking", noTax);
    expect((await call(service, "bookings.getBooking", { id: untaxed.id })).touristTax).toBe(0);
  });

  it("takes the business currency when the booking names none", async () => {
    const { service } = await freshBusinessFile();
    const { currency } = await call(service, "settings.getSettings");
    expect((await mutate(service, "bookings.upsertBooking", STAY)).currency).toBe(currency);
    expect((await mutate(service, "bookings.upsertBooking", { ...STAY, currency: "gbp" })).currency).toBe("GBP");
  });
});

describe("listing and deleting bookings", () => {
  it("gets and lists live bookings, latest check-in first, and a deletion removes one", async () => {
    const { service } = await freshBusinessFile();
    const august = await mutate(service, "bookings.upsertBooking", STAY);
    const june = await mutate(service, "bookings.upsertBooking", { ...STAY, guestName: "June Guest", checkInDate: "2026-06-01", checkOutDate: "2026-06-03" });
    expect((await call(service, "bookings.getBooking", { id: august.id })).id).toBe(august.id);
    expect((await call(service, "bookings.listBookings")).map((b: any) => b.id)).toEqual([august.id, june.id]);

    expect(await mutate(service, "bookings.deleteBooking", { id: august.id })).toEqual({ success: true });
    expect(await call(service, "bookings.getBooking", { id: august.id })).toBeNull();
    expect((await call(service, "bookings.listBookings")).map((b: any) => b.id)).toEqual([june.id]);
    // Deleting it again changes nothing.
    expect(await mutate(service, "bookings.deleteBooking", { id: august.id })).toEqual({ success: true });
    await expect(mutate(service, "bookings.deleteBooking", { id: "BKG-NOTHERE" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("the retired accommodation integrations", () => {
  it("leave none of their tables in the business file, so a deletion touches only the booking", async () => {
    const { service, path } = await freshBusinessFile();
    const booking = await mutate(service, "bookings.upsertBooking", STAY);
    await mutate(service, "bookings.deleteBooking", { id: booking.id });

    const db = await inspect(path);
    const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name);
    expect(tables).toContain("bookings");
    for (const leftover of [
      "accommodation_config",
      "tax_submissions",
      "mydata_submissions",
      "platform_credentials",
      "platform_sync_logs",
      "platform_webhooks",
      "webhook_events",
      "processed_emails",
      "booking_documents",
    ]) {
      expect(tables).not.toContain(leftover);
    }
    // The deletion is one History entry for the booking and nothing else.
    const entries = (await call(service, "activity.list")).entries as any[];
    expect(entries.filter((e) => e.action === "delete").map((e) => [e.entityType, e.entityPublicId])).toEqual([["booking", booking.id]]);
  });
});

describe("History", () => {
  it("records creating, editing and deleting a booking with the desktop app as change source, and undoes each", async () => {
    const { service } = await freshBusinessFile();
    const booking = await mutate(service, "bookings.upsertBooking", STAY);
    await mutate(service, "bookings.upsertBooking", { ...STAY, id: booking.id, expectedVersion: booking.version, touristTax: 10, totalPrice: 420 });
    await mutate(service, "bookings.deleteBooking", { id: booking.id });

    const entries = ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "booking").reverse();
    expect(entries.map((e) => [e.action, e.changeSource, e.reversible, e.entityPublicId, e.entityLabel])).toEqual([
      ["create", "desktop", true, booking.id, "John Guest"],
      ["update", "desktop", true, booking.id, "John Guest"],
      ["delete", "desktop", true, booking.id, "John Guest"],
    ]);
    const undo = (id: string) => mutate(service, "activity.reverse", { id });
    const listed = () => call(service, "bookings.listBookings");

    expect(await undo(entries[2].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([expect.objectContaining({ id: booking.id, touristTax: 10, totalPrice: 420 })]);
    expect(await undo(entries[1].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([expect.objectContaining({ id: booking.id, touristTax: 8, totalPrice: 400 })]);
    expect(await undo(entries[0].id)).toEqual({ reversed: true });
    expect(await listed()).toEqual([]);
    expect(((await call(service, "activity.list")).entries as any[]).filter((e) => e.action === "reverse").map((e) => e.changeSource)).toEqual([
      "desktop",
      "desktop",
      "desktop",
    ]);
  });
});

describe("the accommodation page's read", () => {
  it("carries the live bookings and counts them, confirmed ones apart", async () => {
    const { service } = await freshBusinessFile();
    const kept = await mutate(service, "bookings.upsertBooking", STAY);
    await mutate(service, "bookings.upsertBooking", { ...STAY, guestName: "Cancelled Guest", bookingStatus: "cancelled" });
    const gone = await mutate(service, "bookings.upsertBooking", { ...STAY, guestName: "Gone Guest" });
    await mutate(service, "bookings.deleteBooking", { id: gone.id });

    const page = await call(service, "pageData.getAccommodationPageData");
    expect(page.metrics).toEqual({ totalBookings: 2, confirmedBookings: 1 });
    expect(page.bookings).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: kept.id, guestName: "John Guest", touristTax: 8 })]),
    );
    expect(page.bookings.map((b: any) => b.guestName).sort()).toEqual(["Cancelled Guest", "John Guest"]);
  });
});
