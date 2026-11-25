import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
const upsertRpcListRowMock = vi.hoisted(() => vi.fn());
const removeRpcListRowMock = vi.hoisted(() => vi.fn());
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
    rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: (...args: unknown[]) => upsertRpcListRowMock(...args),
  removeRpcListRow: (...args: unknown[]) => removeRpcListRowMock(...args),
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

const SERVER_ROW = {
  publicId: "CUS-1",
  fullName: "Maria Papadopoulou",
  createdAt: 1,
  updatedAt: 2,
};

describe("customers server-authoritative routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
    upsertRpcListRowMock.mockReset();
    removeRpcListRowMock.mockReset();
  });

  it("creates customers with a client CUS id and mutation id", async () => {
    rpcMutationMock.mockResolvedValue(SERVER_ROW);
    const { saveCustomer } = await import("./storage");

    const saved = await saveCustomer({ full_name: "Maria Papadopoulou" });
    const [ref, args] = rpcMutationMock.mock.calls[0];
    expect(ref).toBe("customers.upsertCustomer");
    expect(String(args.id)).toMatch(/^CUS-/);
    expect(args.clientMutationId).toBe("cmid-test");
    expect(saved.id).toBe("CUS-1");
    // Write-through primes the list cache with the RAW server row (publicId).
    expect(upsertRpcListRowMock).toHaveBeenCalledWith(
      "customers.listCustomers",
      expect.objectContaining({ publicId: "CUS-1" }),
    );
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["customers.listCustomers"]),
    );
  });

  it("merges updates over the current server row before upserting", async () => {
    rpcQueryMock.mockResolvedValue({ ...SERVER_ROW, email: "old@example.com" });
    rpcMutationMock.mockResolvedValue(SERVER_ROW);
    const { updateCustomer } = await import("./storage");

    await updateCustomer("CUS-1", { notes: "VIP treatment" });
    expect(rpcQueryMock.mock.calls[0][0]).toBe("customers.getCustomer");
    const [, args] = rpcMutationMock.mock.calls[0];
    expect(args.id).toBe("CUS-1");
    // Unspecified fields survive the partial patch.
    expect(args.email).toBe("old@example.com");
    expect(args.notes).toBe("VIP treatment");
  });

  it("clears the price list and credit limit an edit sets to none", async () => {
    rpcQueryMock.mockResolvedValue({ ...SERVER_ROW, priceListId: "PLS-1", creditLimit: 500 });
    rpcMutationMock.mockResolvedValue(SERVER_ROW);
    const { updateCustomer } = await import("./storage");

    await updateCustomer("CUS-1", { price_list_id: null, credit_limit: null });
    const [, args] = rpcMutationMock.mock.calls[0];
    expect(args.priceListId).toBeUndefined();
    expect(args.creditLimit).toBeUndefined();
  });

  it("keeps the customer's tax group through an edit that leaves it out, and changes or clears it when one sets it", async () => {
    rpcQueryMock.mockResolvedValue({ ...SERVER_ROW, taxGroupId: "exempt-intra-eu" });
    rpcMutationMock.mockResolvedValue(SERVER_ROW);
    const { updateCustomer } = await import("./storage");

    await updateCustomer("CUS-1", { notes: "Exports only" });
    await updateCustomer("CUS-1", { tax_group_id: "vat-13" });
    await updateCustomer("CUS-1", { tax_group_id: null });

    const sent = rpcMutationMock.mock.calls.map(([, args]) => args.taxGroupId);
    expect(sent).toEqual(["exempt-intra-eu", "vat-13", undefined]);
  });

  it("saves an edit on the version it was based on, so a stale save is refused", async () => {
    // Another window already saved version 3; this edit started from version 2.
    rpcQueryMock.mockResolvedValue({ ...SERVER_ROW, version: 3 });
    rpcMutationMock.mockResolvedValue({ ...SERVER_ROW, version: 3 });
    const { updateCustomer } = await import("./storage");

    await updateCustomer("CUS-1", { notes: "Edited in a second window", version: 2 });
    expect(rpcMutationMock.mock.calls[0][1]).toMatchObject({
      id: "CUS-1",
      expectedVersion: 2,
      clientMutationId: "cmid-test",
    });
  });

  it("reads the version from the server row", async () => {
    rpcQueryMock.mockResolvedValue([{ ...SERVER_ROW, version: 4 }]);
    const { getCustomers } = await import("./storage");

    expect((await getCustomers())[0].version).toBe(4);
  });

  it("deletes customers with a mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteCustomer } = await import("./storage");

    await deleteCustomer("CUS-1");
    expect(rpcMutationMock.mock.calls[0][0]).toBe("customers.deleteCustomer");
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "CUS-1",
      clientMutationId: "cmid-test",
    });
    expect(removeRpcListRowMock).toHaveBeenCalledWith(
      "customers.listCustomers",
      "CUS-1",
    );
  });

  it("asks for a cascade delete only when the dialog confirmed one", async () => {
    rpcMutationMock.mockResolvedValue({ success: true });
    const { deleteCustomer } = await import("./storage");

    await deleteCustomer("CUS-1", true);
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "CUS-1",
      cascade: true,
      clientMutationId: "cmid-test",
    });
  });
});

describe("customer avatar routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  it("uploads the image inside the avatar update, with a fresh mutation id per submit", async () => {
    rpcMutationMock.mockResolvedValue({ ...SERVER_ROW, avatarUrl: "/api/files/file-1" });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const { updateCustomerAvatar } = await import("./storage");
    const image = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

    await updateCustomerAvatar("CUS-1", image);
    await updateCustomerAvatar("CUS-1", image);

    expect(rpcMutationMock.mock.calls).toEqual([
      [
        "customers.updateCustomerAvatar",
        { id: "CUS-1", file: { mimeType: "image/png", data: "iVBORw==" }, clientMutationId: "cmid-first" },
      ],
      [
        "customers.updateCustomerAvatar",
        { id: "CUS-1", file: { mimeType: "image/png", data: "iVBORw==" }, clientMutationId: "cmid-second" },
      ],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["customers.listCustomers", "customers.getCustomer"]),
    );
  });

  it("removes the avatar with a null file and refreshes the customer queries", async () => {
    rpcMutationMock.mockResolvedValue({ ...SERVER_ROW, avatarUrl: null });
    const { updateCustomerAvatar } = await import("./storage");

    await updateCustomerAvatar("CUS-1", null);
    expect(rpcMutationMock).toHaveBeenCalledWith("customers.updateCustomerAvatar", {
      id: "CUS-1",
      file: null,
      clientMutationId: "cmid-test",
    });
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["customers.listCustomers", "customers.getCustomer"]),
    );
  });
});

describe("History undo routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
  });

  it("undoes an entry as a mutation with a fresh client mutation id", async () => {
    rpcMutationMock.mockResolvedValue({ reversed: true });
    const { reverseActivity } = await import("./storage");

    expect(await reverseActivity("entry-1")).toEqual({ reversed: true });
    expect(rpcMutationMock.mock.calls[0][0]).toBe("activity.reverse");
    expect(rpcMutationMock.mock.calls[0][1]).toEqual({
      id: "entry-1",
      clientMutationId: "cmid-test",
    });
  });
});

describe("customer import routing", () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMutationMock.mockReset();
    rpcQueryMock.mockReset();
    invalidateRpcMock.mockReset();
  });

  const request = {
    rows: [["Maria Papadopoulou", "GR"]],
    mapping: { fullName: 0, country: 1 },
    fileName: "clients.csv",
  };

  it("previews as a read, with no client mutation id", async () => {
    rpcQueryMock.mockResolvedValue({ customers: [], errors: [] });
    const { previewCustomerImport } = await import("./storage");

    await previewCustomerImport(request);
    expect(rpcQueryMock).toHaveBeenCalledWith("customers.getImportPreview", request);
    expect(rpcMutationMock).not.toHaveBeenCalled();
  });

  it("imports with a fresh client mutation id per submit and refreshes the customer queries and History", async () => {
    rpcMutationMock.mockResolvedValue({ imported: 1, publicIds: ["CUS-1"] });
    createClientMutationIdMock.mockReturnValueOnce("cmid-first").mockReturnValueOnce("cmid-second");
    const { importCustomers } = await import("./storage");

    expect(await importCustomers(request)).toEqual({ imported: 1, publicIds: ["CUS-1"] });
    await importCustomers(request);

    expect(rpcMutationMock.mock.calls).toEqual([
      ["customers.importCustomers", { ...request, clientMutationId: "cmid-first" }],
      ["customers.importCustomers", { ...request, clientMutationId: "cmid-second" }],
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledWith(
      expect.arrayContaining(["customers.listCustomers", "customers.getCustomerStats", "activity.list"]),
    );
  });
});
