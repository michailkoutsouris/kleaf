import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError, rpcApi, rpcMutation, rpcQuery } from "@/lib/rpc-client";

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
  it("rpcApi yields dotted RPC names", () => {
    expect(rpcApi.customers.listCustomers).toBe("customers.listCustomers");
    expect(rpcApi.invoices.createRepairOrderInvoice).toBe(
      "invoices.createRepairOrderInvoice",
    );
  });

  it("rpcQuery POSTs to /api/rpc/<name> with credentials and returns JSON", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ id: "CUS-1" }]));
    const result = await rpcQuery(rpcApi.customers.listCustomers, { q: "x" });
    expect(result).toEqual([{ id: "CUS-1" }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/rpc\/customers\.listCustomers$/);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body)).toEqual({ q: "x" });
  });

  it("rpcMutation saves with no network connection, because the business file is local", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "CUS-3" }, 200));
    const result = await rpcMutation(rpcApi.customers.upsertCustomer, { fullName: "Offline" });
    expect(result).toEqual({ id: "CUS-3" });
  });

  it("rpcMutation posts args and returns the result", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "CUS-2" }, 200));
    const result = await rpcMutation(rpcApi.customers.upsertCustomer, {
      fullName: "Jane",
    });
    expect(result).toEqual({ id: "CUS-2" });
    expect(fetchMock.mock.calls[0][0]).toMatch(
      /\/api\/rpc\/customers\.upsertCustomer$/,
    );
  });

  it("surfaces server error messages on non-OK responses", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Boom" }, 500));
    await expect(
      rpcMutation(rpcApi.customers.upsertCustomer, {}),
    ).rejects.toThrow("Boom");
  });

  it("reports a failed connection as a retryable error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(rpcQuery(rpcApi.customers.listCustomers, {})).rejects.toMatchObject({
      code: "NETWORK_UNAVAILABLE",
      retryable: true,
    });
  });

  it("sends no organization or session header: there is no sign-in", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    await rpcQuery(rpcApi.customers.listCustomers, {});
    expect(Object.keys(fetchMock.mock.calls[0][1].headers)).toEqual(["Content-Type", "X-Korvin-Request-Id"]);
  });

  it("maps structured conflict responses to RpcError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "VERSION_CONFLICT",
          message: "This record changed",
          retryable: false,
          requestId: "request-1",
          details: { currentVersion: 4 },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const error = await rpcMutation(rpcApi.customers.upsertCustomer, {}).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(RpcError);
    expect(error).toMatchObject({
      code: "VERSION_CONFLICT",
      status: 409,
      retryable: false,
      requestId: "request-1",
      details: { currentVersion: 4 },
    });
  });

  it("preserves the rejected mutation draft in the shared conflict event", async () => {
    const draft = {
      id: "CUS-1",
      fullName: "Locally edited name",
      notes: "Keep this unsaved text",
      expectedVersion: 3,
      clientMutationId: "mutation-original",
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
    window.addEventListener("korvin:version-conflict", listener, { once: true });

    await expect(
      rpcMutation(rpcApi.customers.upsertCustomer, draft),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    expect(conflict?.detail).toMatchObject({
      rpcName: "customers.upsertCustomer",
      draft,
      error: {
        code: "VERSION_CONFLICT",
        details: { currentVersion: 4 },
      },
    });
    window.removeEventListener("korvin:version-conflict", listener);
  });
});
