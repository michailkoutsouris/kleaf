import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => "cmid-test",
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

describe("schedules storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("saves a schedule with a fresh clientMutationId and invalidates the list", async () => {
    rpcMutationMock.mockResolvedValue({ id: "SCH-TEST0001" });
    const { saveSchedule } = await import("./schedules-storage");

    await saveSchedule({
      kind: "report",
      savedReportId: "RPT-AAAA0001",
      cadence: "weekly",
      dayOfWeek: 1,
      hourLocal: 7,
      recipients: ["boss@example.com"],
    });

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("schedules.saveSchedule");
    expect(args).toMatchObject({
      kind: "report",
      savedReportId: "RPT-AAAA0001",
      cadence: "weekly",
      dayOfWeek: 1,
      hourLocal: 7,
      recipients: ["boss@example.com"],
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock.mock.calls[0][0].map(String)).toContain("schedules.listSchedules");
  });

  it("deletes a schedule by id and invalidates", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteSchedule } = await import("./schedules-storage");

    await deleteSchedule("SCH-TEST0001");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("schedules.deleteSchedule");
    expect(args).toMatchObject({ id: "SCH-TEST0001", clientMutationId: "cmid-test" });
    expect(invalidateRpcMock).toHaveBeenCalled();
  });

  it("runs a schedule now and invalidates (lastRunAt changed)", async () => {
    rpcMutationMock.mockResolvedValue({ status: "sent", recipients: [], subject: "s", error: null, emailConfigured: true });
    const { runScheduleNow } = await import("./schedules-storage");

    const result = await runScheduleNow("SCH-TEST0001");

    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(String(ref)).toBe("schedules.runNow");
    expect(args).toMatchObject({ id: "SCH-TEST0001", clientMutationId: "cmid-test" });
    expect(result.status).toBe("sent");
    expect(invalidateRpcMock).toHaveBeenCalled();
  });
});
