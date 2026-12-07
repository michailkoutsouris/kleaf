import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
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
}));

describe("agent grants storage server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("creates a grant for the named agent with a fresh client mutation id each time, and returns its token", async () => {
    rpcMutationMock.mockResolvedValue({ id: "AGT-TEST0001", agentName: "Claude Desktop", token: "kleaf_once" });
    const { createAgentGrant } = await import("./agent-grants-storage");

    const grant = await createAgentGrant("Claude Desktop", "claude");
    await createAgentGrant("Claude Desktop");

    expect(grant.token).toBe("kleaf_once");
    const [[firstRef, first], [secondRef, second]] = rpcMutationMock.mock.calls;
    expect([firstRef, secondRef]).toEqual(["agentGrants.createGrant", "agentGrants.createGrant"]);
    expect(first).toEqual({ agentName: "Claude Desktop", icon: "claude", clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["agentGrants.listGrants"]);
  });

  it("sends only the switches that changed, with a fresh client mutation id each time, and refreshes the list", async () => {
    rpcMutationMock.mockResolvedValue({ id: "AGT-TEST0001" });
    const { updateAgentGrant } = await import("./agent-grants-storage");

    await updateAgentGrant("AGT-TEST0001", { canSeePrices: true });
    await updateAgentGrant("AGT-TEST0001", { areas: ["stock", "sales"], enabled: true });

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("agentGrants.updateGrant");
    expect(first).toEqual({ id: "AGT-TEST0001", canSeePrices: true, clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second).toEqual({ id: "AGT-TEST0001", areas: ["stock", "sales"], enabled: true, clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["agentGrants.listGrants"]);
  });

  it("revokes a grant by id and refreshes the list", async () => {
    rpcMutationMock.mockResolvedValue({ id: "AGT-TEST0001", revoked: true });
    const { revokeAgentGrant } = await import("./agent-grants-storage");

    await revokeAgentGrant("AGT-TEST0001");
    await revokeAgentGrant("AGT-TEST0001");

    const [[ref, first], [, second]] = rpcMutationMock.mock.calls;
    expect(ref).toBe("agentGrants.revokeGrant");
    expect(first).toEqual({ id: "AGT-TEST0001", clientMutationId: expect.stringMatching(/^cmid-/) });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(invalidateRpcMock).toHaveBeenCalledWith(["agentGrants.listGrants"]);
  });
});
