import { afterEach, describe, expect, it } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { formatMoney, formatTotalsByCurrency } from "@/shared/currency";

afterEach(() => setFormatOverride(null));

describe("money in the business currency", () => {
  it("formats an amount in the currency it is given, in the format locale", () => {
    setFormatOverride("en-GB");
    expect(formatMoney(1234.5, "GBP")).toBe("£1,234.50");
    expect(formatMoney(1234.5, "sek")).toBe("SEK\u00a01,234.50");
  });

  it("shows an amount with no currency as a plain number, never a made-up one", () => {
    setFormatOverride("de-DE");
    expect(formatMoney(1234.5, null)).toBe("1.234,50");
    expect(formatMoney(1234.5, "XYZ")).toBe("1.234,50");
  });

  it("totals amounts once per currency and never adds two currencies together", () => {
    setFormatOverride("en-GB");
    const rows = [
      { amount: 100, currency: "GBP" },
      { amount: 50.25, currency: "USD" },
      { amount: 20, currency: "GBP" },
    ];

    expect(formatTotalsByCurrency(rows, "GBP")).toBe("£120.00 · US$50.25");
    expect(formatTotalsByCurrency([], "GBP")).toBe("£0.00");
  });
});
