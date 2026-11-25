import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const nextId = vi.hoisted(() => ({ n: 0 }));

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    createClientMutationId: () => `cmid-${++nextId.n}`,
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
}));

const CRM_QUERIES = ["crm.listLeads", "crm.listActivities", "crm.listDueFollowUps", "activity.list"];
const sentIds = () => rpcMutationMock.mock.calls.map(([, args]) => args.clientMutationId);

describe("CRM server-authoritative routing", () => {
  beforeEach(() => {
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("saves a lead, linking an existing customer, with a fresh client mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LED-1", title: "Fleet", stage: "new" });
    const { saveLead } = await import("./crm-storage");

    await saveLead({ title: "Fleet", customerId: "CUS-1", contactName: "Maria", companyName: "Atlas SA" });
    await saveLead({ id: "LED-1", title: "Fleet", nextFollowUpAt: "2026-07-10" });

    expect(rpcMutationMock.mock.calls.map(([ref]) => ref)).toEqual(["crm.upsertLead", "crm.upsertLead"]);
    expect(rpcMutationMock.mock.calls[0][1]).toMatchObject({
      title: "Fleet",
      customerId: "CUS-1",
      contactName: "Maria",
      companyName: "Atlas SA",
    });
    expect(rpcMutationMock.mock.calls[1][1]).toMatchObject({ id: "LED-1", nextFollowUpAt: "2026-07-10" });
    const [first, second] = sentIds();
    expect(first).toMatch(/^cmid-/);
    expect(second).not.toBe(first);
    expect(invalidateRpcMock).toHaveBeenCalledWith(CRM_QUERIES);
  });

  it("moves a lead with the canonical stage mutation", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LED-1", stage: "lost" });
    const { updateLeadStage } = await import("./crm-storage");

    await updateLeadStage("LED-1", "lost", "price");

    expect(rpcMutationMock).toHaveBeenCalledWith("crm.updateLeadStage", {
      id: "LED-1",
      stage: "lost",
      lostReason: "price",
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(CRM_QUERIES);
  });

  it("logs an activity at the selected date and time", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LDA-1", happenedAt: 1_752_422_400_000 });
    const { addLeadActivity } = await import("./crm-storage");

    await addLeadActivity("LED-1", "call", "Discussed pricing", 1_752_422_400_000);

    expect(rpcMutationMock).toHaveBeenCalledWith("crm.addActivity", {
      leadId: "LED-1",
      kind: "call",
      body: "Discussed pricing",
      happenedAt: 1_752_422_400_000,
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(CRM_QUERIES);
  });

  it("converts a lead into a customer and refreshes the customer list too", async () => {
    rpcMutationMock.mockResolvedValue({ id: "LED-1", stage: "won", customerId: "CUS-9" });
    const { convertLead } = await import("./crm-storage");

    await convertLead("LED-1");
    await convertLead("LED-1");

    expect(rpcMutationMock.mock.calls.map(([ref, args]) => [ref, args.id])).toEqual([
      ["crm.convertLead", "LED-1"],
      ["crm.convertLead", "LED-1"],
    ]);
    const [first, second] = sentIds();
    expect(second).not.toBe(first);
    expect(invalidateRpcMock).toHaveBeenCalledWith([...CRM_QUERIES, "customers.listCustomers"]);
  });

  it("deletes a lead by id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteLead } = await import("./crm-storage");

    await deleteLead("LED-1");

    expect(rpcMutationMock).toHaveBeenCalledWith("crm.deleteLead", {
      id: "LED-1",
      clientMutationId: expect.stringMatching(/^cmid-/),
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(CRM_QUERIES);
  });
});
