import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { BusinessProvider, useBusinessCurrency } from "@/context/BusinessContext";
import { queryClient } from "@/lib/query-client";
import { setFormatOverride } from "@/lib/formats";
import { serveRpc } from "@/test/service";

// The real provider, which reads the settings itself (appWrapper's would stand in for it).
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <BusinessProvider>{children}</BusinessProvider>
  </QueryClientProvider>
);

/** The business file's settings, as settings.getSettings answers them. */
const businessCurrency = (currency: string) => serveRpc({ "settings.getSettings": { baseRegisterAmount: 100, currency, version: 1 } });

afterEach(() => {
  queryClient.clear();
  setFormatOverride(null);
});

describe("the business currency in the UI", () => {
  it("formats every amount in the business currency read from the settings", async () => {
    const service = businessCurrency("GBP");
    setFormatOverride("en-GB");

    const { result } = renderHook(() => useBusinessCurrency(), { wrapper });

    await waitFor(() => expect(result.current.currencyCode).toBe("GBP"));
    expect(service.calls()).toContain("settings.getSettings");
    expect(result.current.formatAmount(1234.5)).toBe("£1,234.50");
    expect(result.current.currencySuffix).toBe("£");
  });

  it("shows plain amounts, never a euro sign, while the settings load", () => {
    serveRpc({ "settings.getSettings": () => new Promise<never>(() => {}) });
    setFormatOverride("de-DE");

    const { result } = renderHook(() => useBusinessCurrency(), { wrapper });

    expect(result.current.currencyCode).toBeNull();
    expect(result.current.formatAmount(1234.5)).toBe("1.234,50");
    expect(result.current.currencySuffix).toBe("");
  });
});
