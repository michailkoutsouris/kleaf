import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { queryClient } from "@/lib/query-client";
import { setFormatOverride } from "@/lib/formats";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

/** The business file's settings, as settings.getSettings answers them. */
function businessCurrency(currency: string | null) {
  const fetchMock = vi.fn(async () => Response.json({ baseRegisterAmount: 100, currency, version: 1 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
  setFormatOverride(null);
});

describe("the business currency in the UI", () => {
  it("formats every amount in the business currency read from the settings", async () => {
    const fetchMock = businessCurrency("GBP");
    setFormatOverride("en-GB");

    const { result } = renderHook(() => useOrganizationCurrency(), { wrapper });

    await waitFor(() => expect(result.current.currencyCode).toBe("GBP"));
    expect(fetchMock).toHaveBeenCalledWith("/api/rpc/settings.getSettings", expect.anything());
    expect(result.current.formatAmount(1234.5)).toBe("£1,234.50");
    expect(result.current.currencySuffix).toBe("£");
  });

  it("shows plain amounts, never a euro sign, while no business currency is chosen", async () => {
    businessCurrency(null);
    setFormatOverride("de-DE");

    const { result } = renderHook(() => useOrganizationCurrency(), { wrapper });

    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(result.current.currencyCode).toBeNull();
    expect(result.current.formatAmount(1234.5)).toBe("1.234,50");
    expect(result.current.currencySuffix).toBe("");
  });
});
