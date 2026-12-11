import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onVersionConflict, RpcError, rpcMutation, rpcQuery, type VersionConflict } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("rpc-client transport", () => {
  it("api yields dotted RPC names", () => {
    expect(api.customers.listCustomers).toBe("customers.listCustomers");
    expect(api.invoices.createRepairOrderInvoice).toBe(
      "invoices.createRepairOrderInvoice",
    );
  });

  it("rpcQuery POSTs to /api/rpc/<name> and returns JSON", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ id: "CUS-1" }]));
    const result = await rpcQuery(api.customers.listCustomers, { q: "x" });
    expect(result).toEqual([{ id: "CUS-1" }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/rpc\/customers\.listCustomers$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ q: "x" });
  });

  it("rpcMutation saves with no network connection, because the business file is local", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "CUS-3" }, 200));
    const result = await rpcMutation(api.customers.upsertCustomer, { fullName: "Offline" });
    expect(result).toEqual({ id: "CUS-3" });
  });

  it("rpcMutation posts args and returns the result", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "CUS-2" }, 200));
    const result = await rpcMutation(api.customers.upsertCustomer, {
      fullName: "Jane",
    });
    expect(result).toEqual({ id: "CUS-2" });
    expect(fetchMock.mock.calls[0][0]).toMatch(
      /\/api\/rpc\/customers\.upsertCustomer$/,
    );
  });

  it("surfaces server error messages on non-OK responses", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "INTERNAL_ERROR", message: "Boom" }, 500));
    await expect(
      rpcMutation(api.customers.upsertCustomer, { fullName: "Ann" }),
    ).rejects.toThrow("Boom");
  });

  it("names a service that did not answer, for reads and writes alike", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(rpcQuery(api.customers.listCustomers)).rejects.toMatchObject({ code: "SERVICE_UNREACHABLE" });
    await expect(rpcMutation(api.customers.upsertCustomer, { fullName: "Ann" })).rejects.toMatchObject({ code: "SERVICE_UNREACHABLE" });
  });

  it("reads a body that is not a coded error as an internal error", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => JSON.parse("<html>") } as Response);
    await expect(rpcQuery(api.customers.listCustomers)).rejects.toMatchObject({ code: "INTERNAL_ERROR", status: 502 });
  });

  it("sends no organization or session header: there is no sign-in", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    await rpcQuery(api.customers.listCustomers, {});
    expect(Object.keys(fetchMock.mock.calls[0][1].headers)).toEqual(["Content-Type"]);
  });

  it("maps structured conflict responses to RpcError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "VERSION_CONFLICT",
          message: "This record changed",
          details: { currentVersion: 4 },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const error = await rpcMutation(api.customers.upsertCustomer, { fullName: "Ann" }).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(RpcError);
    expect(error).toMatchObject({
      code: "VERSION_CONFLICT",
      status: 409,
      details: { currentVersion: 4 },
    });
  });

  it("preserves the rejected mutation draft for the conflict dialog", async () => {
    const draft = {
      id: "CUS-1",
      fullName: "Locally edited name",
      notes: "Keep this unsaved text",
      expectedVersion: 3,
    };
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "VERSION_CONFLICT",
          message: "This record changed",
          details: {
            currentVersion: 4,
            current: { id: "CUS-1", fullName: "Server name", version: 4 },
          },
        }),
        {
          status: 409,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    let conflict: VersionConflict | null = null;
    const stop = onVersionConflict((heard) => {
      conflict = heard;
    });

    await expect(
      rpcMutation(api.customers.upsertCustomer, draft),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    expect(conflict).toMatchObject({
      rpcName: "customers.upsertCustomer",
      draft,
      details: { currentVersion: 4 },
    });
    stop();
  });

  it("sends a fresh clientMutationId with every write, whatever the caller passes", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await rpcMutation(api.customers.upsertCustomer, { id: "CUS-1", fullName: "Ann", clientMutationId: "stale" });
    await rpcMutation(api.customers.upsertCustomer, { id: "CUS-1", fullName: "Ann" });
    const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).clientMutationId);
    expect(sent[0]).not.toBe("stale");
    expect(sent[0]).toEqual(expect.any(String));
    expect(sent[1]).not.toBe(sent[0]);
  });
});
