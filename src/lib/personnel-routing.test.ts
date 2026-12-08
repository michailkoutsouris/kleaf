import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const nextId = vi.hoisted(() => ({ n: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    createClientMutationId: () => `cmid-${++nextId.n}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: vi.fn(),
  removeRpcListRow: vi.fn(),
}));

// The server row as personnel reads return it: the publicId is its id.
const SERVER_ROW = {
  id: "PER-TEST0001",
  publicId: "PER-TEST0001",
  firstName: "Nikos",
  lastName: "Mastoras",
  fullName: "Nikos Mastoras",
  officialTitleUri: "http://data.europa.eu/esco/occupation/f2b15a0e-e65a-438a-affb-29b9d50b77d1",
  officialTitleCode: "7231.1",
  officialTitleLabelEn: "automotive mechanic",
  officialTitleLabelEl: "μηχανικός αυτοκινήτων",
  iscoCode: "7231",
  employmentType: "full_time",
  employmentStatus: "active",
  locationId: "LOC-TEST0001",
  createdAt: 1,
  version: 1,
};

const STAFF_QUERIES = ["personnel.listPersonnel", "pageData.getPersonnelPageData", "shifts.listShifts"];

const mutationCalls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));

describe("staff and shift writes", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset().mockResolvedValue(SERVER_ROW);
    rpcQueryMock.mockReset().mockResolvedValue([SERVER_ROW]);
    invalidateRpcMock.mockReset();
  });

  it("save a staff member without a job title, with a fresh client mutation id each time", async () => {
    const { savePersonnel } = await import("./storage");

    await savePersonnel({ firstName: "Eleni", lastName: "Pappa", employmentType: "part_time", employmentStatus: "active", locationId: "LOC-TEST0001" });
    await savePersonnel({ firstName: "Eleni", lastName: "Pappa", employmentType: "part_time", employmentStatus: "active" });

    const [first, second] = mutationCalls();
    expect(first.name).toBe("personnel.upsertPersonnel");
    expect(first.args).toMatchObject({ firstName: "Eleni", lastName: "Pappa", employmentType: "part_time", locationId: "LOC-TEST0001" });
    expect(first.args.id).toMatch(/^PER-/);
    for (const field of ["officialTitleUri", "officialTitleCode", "officialTitleLabelEn", "officialTitleLabelEl", "iscoCode"]) {
      expect(first.args[field], field).toBeUndefined();
    }
    expect(first.args.clientMutationId).toMatch(/^cmid-/);
    expect(second.args.clientMutationId).not.toBe(first.args.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(STAFF_QUERIES);
  });

  it("edit a staff member over the server row, keeping the job title unless it is cleared", async () => {
    const { updatePersonnel } = await import("./storage");

    await updatePersonnel("PER-TEST0001", { workingHours: { "1": { enabled: true, start: "09:00", end: "17:00" } } });
    await updatePersonnel("PER-TEST0001", {
      officialTitleUri: null,
      officialTitleCode: null,
      officialTitleLabelEn: null,
      officialTitleLabelEl: null,
      iscoCode: null,
      iscoGroup: null,
    });

    const [kept, cleared] = mutationCalls();
    expect(kept.name).toBe("personnel.upsertPersonnel");
    expect(kept.args).toMatchObject({
      id: "PER-TEST0001",
      officialTitleUri: SERVER_ROW.officialTitleUri,
      iscoCode: "7231",
      workingHours: { "1": { enabled: true, start: "09:00", end: "17:00" } },
    });
    expect(cleared.args).toMatchObject({ id: "PER-TEST0001", firstName: "Nikos" });
    expect(cleared.args.officialTitleUri).toBeUndefined();
    expect(cleared.args.iscoCode).toBeUndefined();
    expect(cleared.args.clientMutationId).not.toBe(kept.args.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(STAFF_QUERIES);
  });

  it("delete a staff member by id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deletePersonnel } = await import("./storage");

    await deletePersonnel("PER-TEST0001");

    expect(rpcMutationMock).toHaveBeenCalledWith("personnel.deletePersonnel", {
      id: "PER-TEST0001",
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(STAFF_QUERIES);
  });

  it("save and delete a shift, with a fresh client mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ id: "WSH-TEST0001" });
    const { saveShift, deleteShift } = await import("./shifts-storage");
    const shift = { personnelId: "PER-TEST0001", date: "2026-07-06", startTime: "09:00", endTime: "17:00", breakMinutes: 30 };

    await saveShift(shift);
    await saveShift({ ...shift, id: "WSH-TEST0001", endTime: "18:00", notes: "Stocktake" });
    await deleteShift("WSH-TEST0001");

    const [created, edited, deleted] = mutationCalls();
    expect(created).toEqual({ name: "shifts.upsertShift", args: { ...shift, clientMutationId: expect.stringMatching(/^cmid-/) } });
    expect(edited).toEqual({
      name: "shifts.upsertShift",
      args: { ...shift, id: "WSH-TEST0001", endTime: "18:00", notes: "Stocktake", clientMutationId: expect.stringMatching(/^cmid-/) },
    });
    expect(deleted).toEqual({ name: "shifts.deleteShift", args: { id: "WSH-TEST0001", clientMutationId: expect.stringMatching(/^cmid-/) } });
    expect(new Set([created, edited, deleted].map((c) => c.args.clientMutationId)).size).toBe(3);
    expect(invalidateRpcMock).toHaveBeenCalledTimes(3);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["shifts.listShifts"]);
  });
});
