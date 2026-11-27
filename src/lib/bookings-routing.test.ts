// Booking writes: the RPC name and arguments (the per-stay tourist tax
// included), a fresh client mutation id per submit, and the booking,
// accommodation, calendar and History queries they invalidate.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
let mutationIds = 0;

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds}`,
    rpcQuery: vi.fn(),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
const invalidated = () => invalidateRpcMock.mock.calls.map(([queries]) => [...(queries as string[])].sort());

const BOOKING_QUERIES = [
  "activity.list",
  "bookings.listBookings",
  "calendar.listCalendarPageData",
  "pageData.getAccommodationPageData",
];

const STAY = {
  platform: "booking",
  platform_booking_id: "BC-77",
  property_name: "Sea View",
  guest_name: "Ann Guest",
  guest_email: "ann@example.com",
  guest_country: "DEU",
  check_in_date: "2026-08-01",
  check_out_date: "2026-08-05",
  num_nights: 4,
  num_guests: 2,
  total_price: 400,
  currency: "EUR",
  net_amount: 352,
  tourist_tax: 8,
  booking_date: "2026-07-01",
};

describe("booking writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ publicId: "BKG-1", guestName: "Ann Guest", createdAt: 0 });
    invalidateRpcMock.mockReset();
  });

  it("create and edit a booking with its tourist tax, a fresh client mutation id per submit", async () => {
    const { saveBooking, updateBooking } = await import("./storage");

    await saveBooking(STAY);
    await updateBooking("BKG-1", { ...STAY, tourist_tax: 10, total_price: 420 });

    const expected = {
      platform: "booking",
      platformBookingId: "BC-77",
      propertyName: "Sea View",
      guestName: "Ann Guest",
      guestEmail: "ann@example.com",
      guestCountry: "DEU",
      checkInDate: "2026-08-01",
      checkOutDate: "2026-08-05",
      numNights: 4,
      numGuests: 2,
      totalPrice: 400,
      currency: "EUR",
      netAmount: 352,
      touristTax: 8,
      bookingStatus: "confirmed",
      bookingDate: "2026-07-01",
    };
    const [created, edited] = calls();
    expect(created.name).toBe("bookings.upsertBooking");
    expect(created.args).toMatchObject({ ...expected, clientMutationId: "cmid-1" });
    expect(created.args.id).toMatch(/^BKG-/);
    expect(edited).toEqual({
      name: "bookings.upsertBooking",
      args: { ...expected, id: "BKG-1", touristTax: 10, totalPrice: 420, clientMutationId: "cmid-2" },
    });
    expect(created.args).not.toHaveProperty("environmentTax");
    expect(invalidated()).toEqual([BOOKING_QUERIES, BOOKING_QUERIES]);
  });

  it("delete a booking with a fresh client mutation id each time", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteBooking } = await import("./storage");

    await deleteBooking("BKG-9");
    await deleteBooking("BKG-8");

    expect(calls()).toEqual([
      { name: "bookings.deleteBooking", args: { id: "BKG-9", clientMutationId: "cmid-1" } },
      { name: "bookings.deleteBooking", args: { id: "BKG-8", clientMutationId: "cmid-2" } },
    ]);
    expect(invalidated()).toEqual([BOOKING_QUERIES, BOOKING_QUERIES]);
  });
});
