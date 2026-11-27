// Saved-report writes: the RPC name and arguments, a fresh client mutation id
// per submit, and the saved-report list they invalidate.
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
}));

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
const invalidated = () => invalidateRpcMock.mock.calls.map(([queries]) => queries as string[]);

const CONFIG = {
  source: "purchase_orders",
  metric: { field: "total_amount", agg: "sum" as const },
  groupBy: "supplier",
  filters: [{ field: "status", value: "received" }],
  dateRange: { from: "2026-06-01", to: "2026-06-30" },
  chartType: "bar" as const,
};

describe("saved-report writes", () => {
  beforeEach(() => {
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ publicId: "RPT-AAAA1111", name: "Spend", config: CONFIG });
    invalidateRpcMock.mockReset();
  });

  it("save a new report, then update it, with a fresh client mutation id per submit, and refresh the saved list", async () => {
    const { saveReport } = await import("./reports-storage");

    await saveReport({ name: "Spend", config: CONFIG });
    await saveReport({ id: "RPT-AAAA1111", name: "Spend in June", config: CONFIG });

    expect(calls()).toEqual([
      { name: "reports.saveReport", args: { id: undefined, name: "Spend", config: CONFIG, clientMutationId: "cmid-1" } },
      {
        name: "reports.saveReport",
        args: { id: "RPT-AAAA1111", name: "Spend in June", config: CONFIG, clientMutationId: "cmid-2" },
      },
    ]);
    expect(invalidated()).toEqual([["reports.listReports"], ["reports.listReports"]]);
  });

  it("delete a report by its id with a fresh client mutation id, and refresh the saved list", async () => {
    const { deleteReport } = await import("./reports-storage");

    await deleteReport("RPT-AAAA1111");
    await deleteReport("RPT-AAAA1111");

    expect(calls()).toEqual([
      { name: "reports.deleteReport", args: { id: "RPT-AAAA1111", clientMutationId: "cmid-1" } },
      { name: "reports.deleteReport", args: { id: "RPT-AAAA1111", clientMutationId: "cmid-2" } },
    ]);
    expect(invalidated()).toEqual([["reports.listReports"], ["reports.listReports"]]);
  });

  it("refreshes nothing when the save fails", async () => {
    const { saveReport } = await import("./reports-storage");
    rpcMutationMock.mockRejectedValueOnce(new Error("Unknown report source"));

    await expect(saveReport({ name: "Bad", config: { ...CONFIG, source: "nope" } })).rejects.toThrow("Unknown report source");

    expect(invalidated()).toEqual([]);
  });
});
