import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { savePersonnel } from "@/features/personnel/personnel-storage";
import { recordNotification } from "@/lib/notifications-storage";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

/** Answers every RPC with `[]`, counting the calls by name. */
function stubService() {
  const calls = vi.fn(async (url: string) => Response.json(url.endsWith("personnel.upsertPersonnel") ? { id: "PER-1" } : []));
  vi.stubGlobal("fetch", calls);
  const callsTo = (name: string) => calls.mock.calls.filter(([url]) => url === `/api/rpc/${name}`).length;
  return { calls, callsTo };
}

describe("useRpcQuery", () => {
  it("reads through /api/rpc with no sign-in", async () => {
    const { calls } = stubService();
    const { result } = renderHook(() => useRpcQuery(api.customers.listCustomers), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual([]));
    expect(calls).toHaveBeenCalledWith("/api/rpc/customers.listCustomers", expect.anything());
  });
});

// The web dev build has no change push from the desktop shell: a write refreshes the reads itself.
describe("the one refresh rule in the web build", () => {
  it("refetches every read after a records write, including pages that show the record elsewhere", async () => {
    const { callsTo } = stubService();
    // A staff save used to refresh only the staff reads it listed, so the products page went stale.
    renderHook(() => useRpcQuery(api.catalog.listCatalogItems), { wrapper });
    renderHook(() => useRpcQuery(api.personnel.listPersonnel), { wrapper });
    await waitFor(() => expect(callsTo("catalog.listCatalogItems")).toBe(1));

    await savePersonnel({ firstName: "Maria", lastName: "Example" } as Parameters<typeof savePersonnel>[0]);

    await waitFor(() => expect(callsTo("catalog.listCatalogItems")).toBe(2));
    expect(callsTo("personnel.listPersonnel")).toBe(2);
  });

  it("refetches only the notification center after a notification write", async () => {
    const { callsTo } = stubService();
    renderHook(() => useRpcQuery(api.customers.listCustomers), { wrapper });
    renderHook(() => useRpcQuery(api.notifications.list), { wrapper });
    await waitFor(() => expect(callsTo("notifications.list")).toBe(1));

    await recordNotification({ source: "toast", kind: "info", title: "Saved" } as Parameters<typeof recordNotification>[0]);

    await waitFor(() => expect(callsTo("notifications.list")).toBe(2));
    expect(callsTo("customers.listCustomers")).toBe(1);
  });
});
