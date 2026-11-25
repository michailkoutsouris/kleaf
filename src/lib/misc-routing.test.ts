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

  // What a closure write changes: the closure list and page, the calendar entry, History.
  const REGISTER_CLOSURE_QUERIES = [
    "registerClosures.listRegisterClosures",
    "pageData.getRegisterClosurePageData",
    "calendar.listCalendarPageData",
    "activity.list",
  ];

  it("saves register closures with a client RCL id, the location and a fresh mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const { saveRegisterClosure } = await import("./storage");
    const closure = {
      date: "2026-03-15",
      openingCash: 100,
      cashSales: 60,
      cardSales: 40,
      totalSales: 100,
      closingCash: 160,
      notes: "shift note",
      locationId: "LOC-STORE001",
    };

    await saveRegisterClosure(closure);
    await saveRegisterClosure({ ...closure, id: "RCL-EDIT0001", closingCash: 161 });

    const [[ref, created], [editRef, edited]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("registerClosures.upsertRegisterClosure");
    expect(String(created.id)).toMatch(/^RCL-/);
    expect(created).toEqual({ ...closure, id: created.id, syncId: created.id, clientMutationId: "cmid-first" });
    expect(editRef).toBe("registerClosures.upsertRegisterClosure");
    expect(edited).toEqual({ ...closure, closingCash: 161, id: "RCL-EDIT0001", syncId: "RCL-EDIT0001", clientMutationId: "cmid-second" });
    for (const [queries] of invalidateRpcMock.mock.calls) {
      expect(queries).toEqual(expect.arrayContaining(REGISTER_CLOSURE_QUERIES));
    }
    expect(invalidateRpcMock).toHaveBeenCalledTimes(2);
  });

  it("deletes register closures with a fresh mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const { deleteRegisterClosure } = await import("./storage");

    await deleteRegisterClosure("RCL-42");
    await deleteRegisterClosure("RCL-42");

    expect(rpcMutationMock.mock.calls).toEqual([
      ["registerClosures.deleteRegisterClosure", { id: "RCL-42", syncId: "RCL-42", clientMutationId: "cmid-first" }],
      ["registerClosures.deleteRegisterClosure", { id: "RCL-42", syncId: "RCL-42", clientMutationId: "cmid-second" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(REGISTER_CLOSURE_QUERIES));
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

  it("saves the business time zone via settings.updateTimeZone with a fresh mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ timeZone: "America/Los_Angeles", version: 2 });
    const { saveBusinessTimeZone } = await import("./storage");

    await saveBusinessTimeZone("America/Los_Angeles");

    expect(rpcMutationMock.mock.calls).toEqual([
      ["settings.updateTimeZone", { timeZone: "America/Los_Angeles", clientMutationId: "cmid-test" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(["settings.getSettings"]));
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

