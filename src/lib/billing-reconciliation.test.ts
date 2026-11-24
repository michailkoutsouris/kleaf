import { describe, expect, it, vi } from "vitest";

import {
  hasSuccessfulBillingCheckout,
  reconcileBillingCheckout,
} from "@/lib/billing-reconciliation";

describe("billing checkout reconciliation", () => {
  it("recognizes only a successful Polar return URL", () => {
    expect(hasSuccessfulBillingCheckout("?checkout=success")).toBe(true);
    expect(hasSuccessfulBillingCheckout("?checkout=cancelled")).toBe(false);
    expect(hasSuccessfulBillingCheckout("")).toBe(false);
  });

  it("refreshes through the webhook confirmation window", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const sleep = vi.fn().mockResolvedValue(undefined);

    await reconcileBillingCheckout(refresh, { attempts: 3, delayMs: 1, sleep });

    expect(refresh).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("stops after the caller leaves the Billing page", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const sleep = vi.fn().mockImplementation(async () => {
      cancelled = true;
    });
    let cancelled = false;

    await reconcileBillingCheckout(refresh, {
      attempts: 4,
      isCancelled: () => cancelled,
      sleep,
    });

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
