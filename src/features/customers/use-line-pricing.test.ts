import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { useLinePricing } from "./use-line-pricing";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

// One 10% VAT; the business's catalog prices include tax.
const SETTINGS = {
  currency: "EUR",
  pricesIncludeTax: true,
  taxCodes: [{ id: "vat", label: { en: "VAT" }, rate: 10, kind: "standard", note: {}, applyOnTop: false }],
  taxGroups: [{ id: "vat", label: { en: "VAT" }, codes: ["vat"] }],
  defaultTaxGroup: "vat",
};

/**
 * The local service. The price oracle says the form's first line is priced
 * before tax; a one-line lookup (the customer's price of an item) gets
 * `lookup`'s answer.
 */
function serve(lookup: () => Response = () => Response.json({ prices: [] })) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const args = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("settings.getSettings")) return Response.json(SETTINGS);
    if (url.endsWith("priceLists.getResolvedPrices")) {
      return args.lines.length === 1 ? lookup() : Response.json({ prices: [{ pricesIncludeTax: false }, {}] });
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return (rpc: string) => fetchMock.mock.calls.filter(([url]) => url === `/api/rpc/${rpc}`).map(([, init]) => JSON.parse(String(init?.body)));
}

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children);

afterEach(() => queryClient.clear());

const line = (unitPrice: string, quantity = "1") => ({ catalogItemId: "PSV-1", quantity, unitPrice, discountAmount: "0", taxGroupId: "" });

const pricing = (customerId = "CUS-1") =>
  renderHook(() => useLinePricing({ open: true, customerId, itemTaxGroupId: () => undefined, lines: [line("100"), line("11", "2")] }), {
    wrapper,
  }).result;

describe("useLinePricing", () => {
  it("taxes each line as the oracle says its price stands and sums the rounded lines", async () => {
    serve();
    const result = pricing();
    // 100 before tax gets 10 added; 22 with tax included holds 2.
    await waitFor(() => expect(result.current.taxes.map((tax) => tax.gross)).toEqual([110, 22]));
    expect([result.current.net, result.current.tax, result.current.gross]).toEqual([120, 12, 132]);
  });

  it("hands over the customer's own price and leaves a catalog price alone", async () => {
    const answers = [{ unitPrice: 8, source: "tier" }, { unitPrice: 9, source: "default" }, { unitPrice: 7, source: "tier" }];
    const sent = serve(() => Response.json({ prices: [answers.shift()] }));
    const result = pricing();

    const tier = vi.fn();
    result.current.customerPrice("PSV-1", 3, tier);
    await waitFor(() => expect(tier).toHaveBeenCalledWith("8"));
    expect(sent("priceLists.getResolvedPrices")).toContainEqual({ customerId: "CUS-1", lines: [{ catalogItemId: "PSV-1", quantity: 3 }] });

    // A catalog (default) price is left alone; a later lookup's answer shows the first one was handled.
    const catalog = vi.fn();
    const later = vi.fn();
    result.current.customerPrice("PSV-1", 1, catalog);
    result.current.customerPrice("PSV-1", 2, later);
    await waitFor(() => expect(later).toHaveBeenCalledWith("7"));
    expect(catalog).not.toHaveBeenCalled();
  });

  it("says so when the price can't be looked up, instead of keeping quiet", async () => {
    serve(() => Response.json({ code: "BUSINESS_FILE_LOCKED", message: "The business file is locked" }, { status: 423 }));
    pricing().current.customerPrice("PSV-1", 1, vi.fn());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't look up the customer's price", variant: "destructive" })),
    );
  });
});
