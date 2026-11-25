import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcPageRowMock = vi.hoisted(() => vi.fn());
const removeRpcPageRowMock = vi.hoisted(() => vi.fn());
const createClientMutationIdMock = vi.hoisted(() => vi.fn(() => "cmid-test"));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  class RpcAuthUnavailableError extends Error {
    sessionExpired: boolean;
    constructor(message = "Authentication is unavailable", sessionExpired = false) {
      super(message);
      this.sessionExpired = sessionExpired;
    }
  }
  return {
    rpcApi: api,
    isRpcConfigured: true,
    RpcAuthUnavailableError,
    createClientMutationId: () => createClientMutationIdMock(),
    getRpcScope: () => ({
      organizationId: "org-test",
      userId: "user-test",
      generation: 1,
    }),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: (...args: unknown[]) => upsertRpcPageRowMock(...args),
  removeRpcPageRow: (...args: unknown[]) => removeRpcPageRowMock(...args),
}));

describe("misc storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcPageRowMock.mockReset();
    removeRpcPageRowMock.mockReset();
  });

  it("saves register closures with a client RCL id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { saveRegisterClosure } = await import("./storage");

    await saveRegisterClosure({
      date: "2026-03-15",
      openingCash: 100,
      cashSales: 60,
      cardSales: 40,
      totalSales: 100,
      closingCash: 160,
      notes: "shift note",
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("registerClosures.upsertRegisterClosure");
    expect(String(args.id)).toMatch(/^RCL-/);
    expect(args.syncId).toBe(args.id);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(args).toMatchObject({
      date: "2026-03-15",
      openingCash: 100,
      cashSales: 60,
      cardSales: 40,
      totalSales: 100,
      closingCash: 160,
      notes: "shift note",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["registerClosures.listRegisterClosures"]),
    );
  });

  it("deletes register closures with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteRegisterClosure } = await import("./storage");

    await deleteRegisterClosure("RCL-42");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("registerClosures.deleteRegisterClosure");
    expect(args).toEqual({
      id: "RCL-42",
      syncId: "RCL-42",
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["registerClosures.listRegisterClosures"]),
    );
  });

  it("saves the business currency via settings.updateSettings with a fresh mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ baseRegisterAmount: 200, currency: "GBP", version: 1 });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const { saveSettings } = await import("./storage");

    await saveSettings({ baseRegisterAmount: 200, currency: "GBP" });
    await saveSettings({ baseRegisterAmount: 200, currency: "gbp", version: 1 });

    expect(rpcMutationMock.mock.calls.map(([ref, args]) => [ref, args.currency, args.clientMutationId])).toEqual([
      ["settings.updateSettings", "GBP", "cmid-first"],
      ["settings.updateSettings", "GBP", "cmid-second"],
    ]);
    expect(rpcMutationMock.mock.calls[1][1]).toMatchObject({ baseRegisterAmount: 200, expectedVersion: 1 });
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["settings.getSettings"]),
    );
  });

  it("keeps the settings out of browser storage, which is unencrypted on disk", async () => {
    rpcMutationMock.mockResolvedValue({ baseRegisterAmount: 321, currency: "GBP", version: 2 });
    const { saveSettings } = await import("./storage");

    await saveSettings({ baseRegisterAmount: 321, currency: "GBP", version: 1 });

    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/GBP|321/);
  });

  it("saves the business profile via businessProfile.saveBusinessProfile", async () => {
    rpcMutationMock.mockResolvedValue({ companyName: "Example Workshop Ltd", version: 2 });
    const { saveBusinessProfile } = await import("./storage");

    await saveBusinessProfile({ companyName: "Example Workshop Ltd", taxId: "123456783" }, 1);
    await saveBusinessProfile({ companyName: "First save" }, 0);

    expect(rpcMutationMock.mock.calls).toEqual([
      [
        "businessProfile.saveBusinessProfile",
        { companyName: "Example Workshop Ltd", taxId: "123456783", expectedVersion: 1, clientMutationId: "cmid-test" },
      ],
      ["businessProfile.saveBusinessProfile", { companyName: "First save", clientMutationId: "cmid-test" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["businessProfile.getBusinessProfile"]),
    );
  });

  it("saves bookings with a client BKG id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({
      publicId: "BKG-1",
      guestName: "Guest",
      guestEmail: "guest@example.com",
      checkInDate: "2026-05-01",
      checkOutDate: "2026-05-03",
      numNights: 2,
      numGuests: 2,
      totalPrice: 200,
      createdAt: Date.now(),
    });
    const { saveBooking } = await import("./storage");

    await saveBooking({
      guest_name: "Guest",
      guest_email: "guest@example.com",
      check_in_date: "2026-05-01",
      check_out_date: "2026-05-03",
      num_nights: 2,
      num_guests: 2,
      total_price: 200,
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("bookings.upsertBooking");
    expect(String(args.id)).toMatch(/^BKG-/);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(args.guestName).toBe("Guest");
    // Write-through primes the accommodation page `bookings` field with the
    // returned row (upsertBooking matches listBookings shape).
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getAccommodationPageData",
      "bookings",
      expect.objectContaining({ publicId: "BKG-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["bookings.listBookings"]),
    );
  });

  it("deletes bookings with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteBooking } = await import("./storage");

    await deleteBooking("BKG-9");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("bookings.deleteBooking");
    expect(args).toEqual({ id: "BKG-9", clientMutationId: "cmid-test" });
    expect(removeRpcPageRowMock).toHaveBeenCalledWith(
      "pageData.getAccommodationPageData",
      "bookings",
      "BKG-9",
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["bookings.listBookings"]),
    );
  });

});

describe("calendar storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcPageRowMock.mockReset();
    removeRpcPageRowMock.mockReset();
  });

  it("saves calendar events with a client CAL id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "custom:CAL-1" });
    const { saveCalendarEvent } = await import("./calendar-storage");

    await saveCalendarEvent({
      title: "Event",
      startAt: "2026-06-01T10:00:00.000Z",
      endAt: "2026-06-01T11:00:00.000Z",
      allDay: false,
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("calendar.upsertCalendarEvent");
    expect(String(args.id)).toMatch(/^CAL-/);
    expect(args.syncId).toBe(args.id);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(args.title).toBe("Event");
    // Write-through primes the calendar page `events` field with the returned
    // projection event (id `custom:<publicId>`).
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "calendar.listCalendarPageData",
      "events",
      expect.objectContaining({ id: "custom:CAL-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["calendar.listCalendarPageData"]),
    );
  });

  it("deletes calendar events with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "CAL-2" });
    const { deleteCalendarEvent } = await import("./calendar-storage");

    await deleteCalendarEvent("CAL-2");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("calendar.deleteCalendarEvent");
    expect(args.id).toBe("CAL-2");
    expect(args.syncId).toBe("CAL-2");
    expect(args.clientMutationId).toBe("cmid-test");
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["calendar.listCalendarPageData"]),
    );
  });
});
