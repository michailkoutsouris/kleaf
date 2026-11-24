import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureRpcScope,
  RpcError,
  RpcAuthUnavailableError,
  rpcApi,
  rpcMutation,
  rpcQuery,
} from "@/lib/rpc-client";
import {
  clearDatabaseCapacityOutage,
  isDatabaseCapacityOutageActive,
  resetDatabaseCapacityOutageForTests,
} from "@/lib/database-capacity";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  configureRpcScope({ organizationId: null, userId: null });
  resetDatabaseCapacityOutageForTests();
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

  it("maps 401 to a session-expired RpcAuthUnavailableError", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Unauthorized" }, 401));
    await expect(
      rpcQuery(rpcApi.customers.listCustomers, {}),
    ).rejects.toMatchObject({
      name: "RpcAuthUnavailableError",
      sessionExpired: true,
    });
  });

  it("surfaces server error messages on non-OK responses", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Boom" }, 500));
    await expect(
      rpcMutation(rpcApi.customers.upsertCustomer, {}),
    ).rejects.toThrow("Boom");
  });

  it("opens the client circuit on capacity exhaustion and fails fast afterward", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      code: "DATABASE_CAPACITY_EXHAUSTED",
      message: "The service is temporarily unavailable.",
      retryable: false,
    }, 503));

    await expect(
      rpcQuery(rpcApi.customers.listCustomers, {}),
    ).rejects.toMatchObject({
      code: "DATABASE_CAPACITY_EXHAUSTED",
      retryable: false,
    });
    expect(isDatabaseCapacityOutageActive()).toBe(true);

    await expect(
      rpcQuery(rpcApi.customers.listCustomers, {}),
    ).rejects.toMatchObject({ code: "DATABASE_CAPACITY_EXHAUSTED" });
    expect(fetchMock).toHaveBeenCalledOnce();
    clearDatabaseCapacityOutage();
  });

  it("treats network failures as transient (not session-expired)", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(
      rpcQuery(rpcApi.customers.listCustomers, {}),
    ).rejects.toMatchObject({
      name: "RpcAuthUnavailableError",
      sessionExpired: false,
    });
    expect(RpcAuthUnavailableError).toBeDefined();
  });

  it("binds requests to an organization and rejects a mismatched echo", async () => {
    configureRpcScope({ organizationId: "org-1", userId: "user-1" });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "X-Korvin-Organization-Id": "org-2" },
      }),
    );

    await expect(rpcQuery(rpcApi.customers.listCustomers, {})).rejects.toMatchObject({
      code: "ORG_CONTEXT_CHANGED",
      status: 409,
    });
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers["X-Korvin-Organization-Id"]).toBe("org-1");
    expect(headers["X-Korvin-Request-Id"]).toBeTruthy();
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
    configureRpcScope({ organizationId: "org-1", userId: "user-1" });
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
          headers: {
            "Content-Type": "application/json",
            "X-Korvin-Organization-Id": "org-1",
          },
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
      organizationId: "org-1",
      draft,
      error: {
        code: "VERSION_CONFLICT",
        details: { currentVersion: 4 },
      },
    });
    window.removeEventListener("korvin:version-conflict", listener);
  });

  it("suppresses a response from a request whose scope changed", async () => {
    configureRpcScope({ organizationId: "org-before", userId: "user-1" });
    let resolveResponse!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveResponse = resolve;
      }),
    );
    const request = rpcQuery(rpcApi.customers.listCustomers, {});
    configureRpcScope({ organizationId: "org-after", userId: "user-1" });
    resolveResponse(new Response(JSON.stringify([]), { status: 200 }));
    await expect(request).rejects.toMatchObject({ code: "ORG_CONTEXT_CHANGED" });
  });
});
