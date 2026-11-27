// Appointment and schedule-settings writes on the internal schedule: the RPC
// name and arguments, a fresh client mutation id per submit, and the
// appointment and schedule queries they invalidate.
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

const APPOINTMENT_AND_SCHEDULE_QUERIES = [
  "pageData.getVehiclesPageData",
  "pageData.getAppointmentsPageData",
  "serviceAppointments.getAvailableSlots",
  "calendar.listCalendarPageData",
];

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));

describe("appointment writes on the internal schedule", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ id: "APT-1", publicId: "APT-1" });
    invalidateRpcMock.mockReset();
  });

  it("save an appointment with a fresh client mutation id per submit and refresh the schedule", async () => {
    const { saveServiceAppointment } = await import("./appointments-storage");
    const appointment = {
      personnelId: "PER-1",
      serviceId: "PSV-1",
      locationId: "LOC-1",
      customerName: "Maria",
      durationMinutes: 60,
      scheduledStart: "2030-07-22T10:00",
      scheduledEnd: "2030-07-22T11:00",
      status: "scheduled" as const,
      appointmentType: "service" as const,
    };

    await saveServiceAppointment(appointment, { id: "APT-1", expectedVersion: 2 });
    await saveServiceAppointment(appointment, { id: "APT-1", expectedVersion: 2 });

    const [first, second] = calls();
    expect(first).toEqual({
      name: "serviceAppointments.upsertServiceAppointment",
      args: {
        id: "APT-1",
        syncId: "APT-1",
        expectedVersion: 2,
        personnelId: "PER-1",
        serviceId: "PSV-1",
        locationId: "LOC-1",
        customerName: "Maria",
        durationMinutes: 60,
        scheduledStart: "2030-07-22T10:00",
        scheduledEnd: "2030-07-22T11:00",
        status: "scheduled",
        appointmentType: "service",
        clientMutationId: "cmid-1",
      },
    });
    expect(second.args.clientMutationId).toBe("cmid-2");
    expect(invalidateRpcMock).toHaveBeenCalledWith(APPOINTMENT_AND_SCHEDULE_QUERIES);
  });

  it("change a status and delete with a fresh client mutation id each, refreshing the schedule", async () => {
    const { deleteServiceAppointment, updateServiceAppointmentStatus } = await import("./appointments-storage");

    await updateServiceAppointmentStatus("APT-1", "cancelled", { expectedVersion: 3 });
    await deleteServiceAppointment("APT-1", { expectedVersion: 4 });

    expect(calls()).toEqual([
      {
        name: "serviceAppointments.updateServiceAppointmentStatus",
        args: { id: "APT-1", status: "cancelled", expectedVersion: 3, clientMutationId: expect.stringMatching(/^cmid-/) },
      },
      {
        name: "serviceAppointments.deleteServiceAppointment",
        args: { id: "APT-1", expectedVersion: 4, clientMutationId: expect.stringMatching(/^cmid-/) },
      },
    ]);
    const [statusCall, deleteCall] = calls();
    expect(statusCall.args.clientMutationId).not.toBe(deleteCall.args.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledTimes(2);
    for (const [queries] of invalidateRpcMock.mock.calls) expect(queries).toEqual(APPOINTMENT_AND_SCHEDULE_QUERIES);
  });

  it("send no confirmation email: the confirmation is a PDF, an email draft or a printout", async () => {
    expect(Object.keys(await import("./appointments-storage"))).not.toContain("sendServiceAppointmentConfirmation");
  });
});

describe("schedule-settings writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ schedule: {}, timeZone: "Asia/Tokyo", version: 2 });
    invalidateRpcMock.mockReset();
  });

  it("save the slot rules and the time zone through one dispatch call with a fresh client mutation id per submit", async () => {
    const { saveScheduleSettings } = await import("./appointments-storage");
    const rules = { slotMinutes: 45, bufferMinutes: 10, backToBack: "only" as const, anchorMode: "open" as const, durationMode: "round" as const, timeZone: "Asia/Tokyo" };

    await saveScheduleSettings(rules);
    await saveScheduleSettings({ staffClosures: [] });

    expect(calls()).toEqual([
      { name: "settings.updateScheduleSettings", args: { ...rules, clientMutationId: "cmid-1" } },
      { name: "settings.updateScheduleSettings", args: { staffClosures: [], clientMutationId: "cmid-2" } },
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(expect.arrayContaining(["settings.getSettings", ...APPOINTMENT_AND_SCHEDULE_QUERIES]));
  });
});
