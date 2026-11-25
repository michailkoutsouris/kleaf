import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcPageRowMock = vi.hoisted(() => vi.fn());
const nextId = vi.hoisted(() => ({ n: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++nextId.n}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcPageRow: (...args: unknown[]) => upsertRpcPageRowMock(...args),
}));

const CALENDAR_QUERIES = ["calendar.listCalendarPageData", "activity.list"];

describe("calendar storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcPageRowMock.mockReset();
  });

  it("saves calendar events with a client CAL id and a fresh client mutation id each time", async () => {
    rpcMutationMock.mockResolvedValue({ id: "custom:CAL-1" });
    const { saveCalendarEvent } = await import("./calendar-storage");

    await saveCalendarEvent({
      title: "Event",
      startAt: "2026-06-01T10:00:00.000Z",
      endAt: "2026-06-01T11:00:00.000Z",
      allDay: false,
    });
    await saveCalendarEvent({
      id: "CAL-1",
      title: "Event moved",
      startAt: "2026-06-02T10:00:00.000Z",
      allDay: false,
      newCalendarTitle: "Workshop",
      newCalendarColor: "#0f766e",
    });

    const [[firstRef, first], [secondRef, second]] = rpcMutationMock.mock.calls;
    expect([firstRef, secondRef]).toEqual(["calendar.upsertCalendarEvent", "calendar.upsertCalendarEvent"]);
    expect(String(first.id)).toMatch(/^CAL-/);
    expect(first).toMatchObject({ title: "Event", syncId: first.id });
    expect(second).toMatchObject({ id: "CAL-1", title: "Event moved", newCalendarTitle: "Workshop", newCalendarColor: "#0f766e" });
    expect(first.clientMutationId).toMatch(/^cmid-/);
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    // Write-through primes the calendar page `events` field with the returned
    // projection event (id `custom:<publicId>`).
    expect(upsertRpcPageRowMock).toHaveBeenCalledWith(
      "calendar.listCalendarPageData",
      "events",
      expect.objectContaining({ id: "custom:CAL-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(CALENDAR_QUERIES);
  });

  it("deletes calendar events by id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "CAL-2" });
    const { deleteCalendarEvent } = await import("./calendar-storage");

    await deleteCalendarEvent("CAL-2");

    const [[ref, args]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("calendar.deleteCalendarEvent");
    expect(args).toMatchObject({ id: "CAL-2", syncId: "CAL-2", clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(invalidateRpcMock).toHaveBeenCalledWith(CALENDAR_QUERIES);
  });

  it("adds and edits a local calendar's title, colour and default visibility with a fresh client mutation id each time", async () => {
    rpcMutationMock.mockResolvedValue({ id: "CLS-1", title: "Workshop", color: "#0f766e", defaultVisible: true, version: 1 });
    const { saveCalendar } = await import("./calendar-storage");

    await saveCalendar({ title: "Workshop", color: "#0f766e", defaultVisible: true });
    await saveCalendar({ id: "CLS-1", title: "Garage", color: "#1d4ed8", defaultVisible: false, expectedVersion: 1 });

    const [[firstRef, first], [secondRef, second]] = rpcMutationMock.mock.calls;
    expect([firstRef, secondRef]).toEqual(["calendar.upsertCalendar", "calendar.upsertCalendar"]);
    expect(first).toEqual({
      title: "Workshop",
      color: "#0f766e",
      defaultVisible: true,
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(second).toEqual({
      id: "CLS-1",
      title: "Garage",
      color: "#1d4ed8",
      defaultVisible: false,
      expectedVersion: 1,
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(CALENDAR_QUERIES);
  });

  it("deletes a local calendar by id", async () => {
    rpcMutationMock.mockResolvedValue({ id: "CLS-1" });
    const { deleteCalendar } = await import("./calendar-storage");

    await deleteCalendar("CLS-1");

    expect(rpcMutationMock).toHaveBeenCalledWith("calendar.deleteCalendar", {
      id: "CLS-1",
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(CALENDAR_QUERIES);
  });
});
