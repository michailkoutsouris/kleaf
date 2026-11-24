import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { markLocalFirstTiming } from "@/lib/local-first-timing";

type TimingGlobal = typeof globalThis & {
  __LMKORVIN_LOCAL_FIRST_TIMING__?: unknown;
  __LMKORVIN_LOCAL_FIRST_DEBUG__?: boolean;
  __LMKORVIN_LOCAL_FIRST_TIMING_LABELS__?: unknown;
};

describe("local-first debug timing", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const timingGlobal = globalThis as TimingGlobal;
    delete timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING__;
    delete timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING_LABELS__;
    timingGlobal.__LMKORVIN_LOCAL_FIRST_DEBUG__ = true;
  });

  afterEach(() => {
    const timingGlobal = globalThis as TimingGlobal;
    delete timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING__;
    delete timingGlobal.__LMKORVIN_LOCAL_FIRST_DEBUG__;
    delete timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING_LABELS__;
  });

  it("throttles repeated debug logs for the same label", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});

    for (let index = 0; index < 100; index += 1) {
      markLocalFirstTiming("collection listener fired", {
        collection: "customers",
      });
    }

    expect(debug.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("keeps personnel collection debug logs bounded", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});

    for (let index = 0; index < 100; index += 1) {
      markLocalFirstTiming("collection listener fired", {
        collection: "personnel",
      });
    }

    expect(debug.mock.calls.length).toBeLessThanOrEqual(5);
  });
});
