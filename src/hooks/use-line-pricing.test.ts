import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { getResolvedPrices, toast } = vi.hoisted(() => ({ getResolvedPrices: vi.fn(), toast: vi.fn() }));

vi.mock("@/features/customers/price-lists-storage", () => ({ getResolvedPrices }));
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));
// The oracle says the first line's price is before tax.
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: { prices: [{ pricesIncludeTax: false }, {}] } }),
}));
vi.mock("@/hooks/use-tax-settings", async () => {
  const engine = await vi.importActual<typeof import("@/shared/tax-engine")>("@/shared/tax-engine");
  const settings: import("@/shared/tax-engine").TaxSettings = {
    taxCodes: [{ id: "vat", label: { en: "VAT" }, rate: 10, kind: "standard", note: {}, applyOnTop: false }],
    taxGroups: [{ id: "vat", label: { en: "VAT" }, codes: ["vat"] }],
    defaultTaxGroup: "vat",
  };
  return {
    useTaxSettings: () => ({
      settings,
      pricesIncludeTax: true,
      lineTaxes: (amount: number, pricesIncludeTax: boolean, ...groups: Array<string | null | undefined>) =>
        engine.computeLineTaxes(settings, { amount: engine.roundMoney(amount), pricesIncludeTax, taxGroupId: engine.lineTaxGroupId(settings, ...groups) }),
    }),
  };
});

import { useLinePricing } from "./use-line-pricing";

const line = (unitPrice: string, quantity = "1") => ({ catalogItemId: "PSV-1", quantity, unitPrice, discountAmount: "0", taxGroupId: "" });

const pricing = (customerId = "CUS-1") =>
  renderHook(() =>
    useLinePricing({ open: true, customerId, itemTaxGroupId: () => undefined, lines: [line("100"), line("11", "2")] }),
  ).result.current;

describe("useLinePricing", () => {
  it("taxes each line as the oracle says its price stands and sums the rounded lines", () => {
    const result = pricing();
    // 100 before tax gets 10 added; 22 with tax included holds 2.
    expect(result.taxes.map((tax) => tax.gross)).toEqual([110, 22]);
    expect([result.net, result.tax, result.gross]).toEqual([120, 12, 132]);
  });

  it("hands over the customer's own price and leaves a catalog price alone", async () => {
    const apply = vi.fn();
    getResolvedPrices.mockResolvedValueOnce({ prices: [{ unitPrice: 8, source: "tier" }] });
    pricing().customerPrice("PSV-1", 3, apply);
    await waitFor(() => expect(apply).toHaveBeenCalledWith("8"));
    expect(getResolvedPrices).toHaveBeenCalledWith("CUS-1", [{ catalogItemId: "PSV-1", quantity: 3 }]);

    apply.mockClear();
    getResolvedPrices.mockResolvedValueOnce({ prices: [{ unitPrice: 9, source: "default" }] });
    pricing().customerPrice("PSV-1", 1, apply);
    await waitFor(() => expect(getResolvedPrices).toHaveBeenCalledTimes(2));
    expect(apply).not.toHaveBeenCalled();
  });

  it("says so when the price can't be looked up, instead of keeping quiet", async () => {
    getResolvedPrices.mockRejectedValueOnce(new Error("The business file is locked"));
    pricing().customerPrice("PSV-1", 1, vi.fn());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't look up the customer's price", description: "The business file is locked", variant: "destructive" }),
      ),
    );
  });
});
