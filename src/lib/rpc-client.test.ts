import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError, rpcMutation, rpcQuery } from "@/lib/rpc-client";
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
      rpcMutation(api.customers.upsertCustomer, {}),
    ).rejects.toThrow("Boom");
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
    const error = await rpcMutation(api.customers.upsertCustomer, {}).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(RpcError);
    expect(error).toMatchObject({
      code: "VERSION_CONFLICT",
      status: 409,
      details: { currentVersion: 4 },
    });
  });

  it("preserves the rejected mutation draft in the shared conflict event", async () => {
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
    let conflict: CustomEvent | null = null;
    const listener = (event: Event) => {
      conflict = event as CustomEvent;
    };
    window.addEventListener("kleaf:version-conflict", listener, { once: true });

    await expect(
      rpcMutation(api.customers.upsertCustomer, draft),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    expect(conflict?.detail).toMatchObject({
      rpcName: "customers.upsertCustomer",
      draft,
      error: {
        code: "VERSION_CONFLICT",
        details: { currentVersion: 4 },
      },
    });
    window.removeEventListener("kleaf:version-conflict", listener);
  });

  it("sends a fresh clientMutationId with every write, whatever the caller passes", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await rpcMutation(api.customers.upsertCustomer, { id: "CUS-1", clientMutationId: "stale" });
    await rpcMutation(api.customers.upsertCustomer, { id: "CUS-1" });
    const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).clientMutationId);
    expect(sent[0]).not.toBe("stale");
    expect(sent[0]).toEqual(expect.any(String));
    expect(sent[1]).not.toBe(sent[0]);
  });
});
