import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    createClientMutationId: () => "cmid-crm-test",
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

describe("CRM server-authoritative routing", () => {
  beforeEach(() => {
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("links an existing customer when saving a lead", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LED-1", title: "Fleet", stage: "new" });
    const { saveLead } = await import("./crm-storage");

    await saveLead({
      title: "Fleet",
      customerId: "CUS-1",
      contactName: "Maria",
      companyName: "Atlas SA",
    });

    expect(rpcMutationMock).toHaveBeenCalledWith(
      "crm.upsertLead",
      expect.objectContaining({
        title: "Fleet",
        customerId: "CUS-1",
        clientMutationId: "cmid-crm-test",
      }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(["crm.listLeads"]);
  });

  it("moves a lead with the canonical stage mutation", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LED-1", stage: "offer" });
    const { updateLeadStage } = await import("./crm-storage");

    await updateLeadStage("LED-1", "offer");

    expect(rpcMutationMock).toHaveBeenCalledWith(
      "crm.updateLeadStage",
      expect.objectContaining({
        id: "LED-1",
        stage: "offer",
        clientMutationId: "cmid-crm-test",
      }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["crm.listLeads", "crm.listActivities"]),
    );
  });

  it("logs an activity at the selected date and time", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LDA-1", happenedAt: 1_752_422_400_000 });
    const { addLeadActivity } = await import("./crm-storage");

    await addLeadActivity("LED-1", "call", "Discussed pricing", 1_752_422_400_000);

    expect(rpcMutationMock).toHaveBeenCalledWith(
      "crm.addActivity",
      expect.objectContaining({
        leadId: "LED-1",
        kind: "call",
        body: "Discussed pricing",
        happenedAt: 1_752_422_400_000,
        clientMutationId: "cmid-crm-test",
      }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(["crm.listActivities"]);
  });
});
