import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    createClientMutationId: () => "cmid-billing-test",
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

describe("billing storage routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
  });

  it("starts checkout with the selected billing period", async () => {
    rpcMutationMock.mockResolvedValue({ url: "https://polar.test/checkout" });
    const { startCheckout } = await import("./billing-storage");

    await expect(startCheckout("growth", "annual")).resolves.toBe(
      "https://polar.test/checkout",
    );

    expect(rpcMutationMock).toHaveBeenCalledWith("billing.createCheckout", {
      plan: "growth",
      billingPeriod: "annual",
      clientMutationId: "cmid-billing-test",
    });
  });

  it("submits enterprise leads through the public lead RPC", async () => {
    rpcMutationMock.mockResolvedValue({ ok: true, publicId: "ELD-ABC12345" });
    const { submitEnterpriseLead } = await import("./billing-storage");

    await submitEnterpriseLead({
      companyName: "Acme",
      email: "sales@example.test",
      seatsEstimate: 20,
    });

    expect(rpcMutationMock).toHaveBeenCalledWith("enterprise.submitLead", {
      companyName: "Acme",
      email: "sales@example.test",
      seatsEstimate: 20,
      source: "pricing",
      clientMutationId: "cmid-billing-test",
    });
  });

  it("cancels subscriptions with the selected timing", async () => {
    rpcMutationMock.mockResolvedValue({
      ok: true,
      plan: "growth",
      status: "active",
      cancelAtPeriodEnd: true,
    });
    const { cancelSubscription } = await import("./billing-storage");

    await expect(cancelSubscription("period_end")).resolves.toMatchObject({
      ok: true,
      cancelAtPeriodEnd: true,
    });

    expect(rpcMutationMock).toHaveBeenCalledWith("billing.cancelSubscription", {
      mode: "period_end",
      clientMutationId: "cmid-billing-test",
    });
  });
});
