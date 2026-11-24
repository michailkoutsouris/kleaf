import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applySyncResponse, fetchSyncChanges } from "@/lib/realtime-sync";
import { resetDatabaseCapacityOutageForTests } from "@/lib/database-capacity";

const orgKey = (orgId: string, name = "customers.listCustomers") =>
  ["rpc", "org", orgId, name, {}] as const;

function client() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  resetDatabaseCapacityOutageForTests();
});
afterEach(() => vi.unstubAllGlobals());

describe("realtime cursor convergence", () => {
  it("preserves retryable auth-session availability errors from catch-up", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        code: "AUTH_SESSION_UNAVAILABLE",
        message: "Authentication is temporarily unavailable. Please try again.",
        retryable: true,
        requestId: "request-1",
      }), {
        status: 503,
        headers: {
          "Content-Type": "application/json",
          "X-Korvin-Request-Id": "request-1",
        },
      }),
    ));

    await expect(
      fetchSyncChanges({ type: "user", id: "user-1" }, "10"),
    ).rejects.toMatchObject({
      status: 503,
      code: "AUTH_SESSION_UNAVAILABLE",
      retryable: true,
      requestId: "request-1",
    });
  });

  it("marks capacity exhaustion as a non-retryable outage", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        code: "DATABASE_CAPACITY_EXHAUSTED",
        message: "The service is temporarily unavailable.",
        retryable: false,
      }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchSyncChanges({ type: "user", id: "user-1" }, "10"),
    ).rejects.toMatchObject({
      code: "DATABASE_CAPACITY_EXHAUSTED",
      retryable: false,
    });
    await expect(
      fetchSyncChanges({ type: "user", id: "user-1" }, "10"),
    ).rejects.toMatchObject({ code: "DATABASE_CAPACITY_EXHAUSTED" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("invalidates the complete changed scope on only the processing QueryClient", async () => {
    const firstTab = client();
    const secondTab = client();
    firstTab.setQueryData(orgKey("org-1"), [{ id: "CUS-1" }]);
    firstTab.setQueryData(orgKey("org-2"), [{ id: "CUS-2" }]);
    secondTab.setQueryData(orgKey("org-1"), [{ id: "CUS-OLD" }]);

    await applySyncResponse(
      firstTab,
      { type: "organization", id: "org-1" },
      "4",
      {
        changes: [{ cursor: "5", entityKind: "customers" }],
        highWaterCursor: "5",
        resetRequired: false,
      },
    );

    expect(firstTab.getQueryState(orgKey("org-1"))?.isInvalidated).toBe(true);
    expect(firstTab.getQueryState(orgKey("org-2"))?.isInvalidated).toBe(false);
    expect(secondTab.getQueryState(orgKey("org-1"))?.isInvalidated).toBe(false);
  });

  it("discards inactive cached rows when retention requires a reset", async () => {
    const queryClient = client();
    queryClient.setQueryData(orgKey("org-1"), [{ id: "stale" }]);
    queryClient.setQueryData(orgKey("org-2"), [{ id: "isolated" }]);

    const cursor = await applySyncResponse(
      queryClient,
      { type: "organization", id: "org-1" },
      "1",
      { changes: [], highWaterCursor: "100", resetRequired: true },
    );

    expect(cursor).toBe("100");
    expect(queryClient.getQueryData(orgKey("org-1"))).toBeUndefined();
    expect(queryClient.getQueryData(orgKey("org-2"))).toEqual([{ id: "isolated" }]);
  });
});
