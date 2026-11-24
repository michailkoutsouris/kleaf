import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { invalidateRpc, queryClient } from "@/lib/query-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("useRpcQuery", () => {
  it("reads through /api/rpc with no sign-in, and a write's invalidation refetches it", async () => {
    const fetchMock = vi.fn(async () => Response.json([{ publicId: "CUS-AAAAAAAA" }]));
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useRpcQuery(api.customers.listCustomers), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual([{ publicId: "CUS-AAAAAAAA" }]));
    expect(fetchMock).toHaveBeenCalledWith("/api/rpc/customers.listCustomers", expect.anything());

    invalidateRpc([api.customers.listCustomers]);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
