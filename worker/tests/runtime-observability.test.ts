import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  reportDatabaseCapacityExhausted,
  resetRuntimeObservabilityStateForTests,
} from "../src/lib/runtime-observability";

describe("runtime failure diagnostics", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetRuntimeObservabilityStateForTests();
  });

  it("logs the root capacity incident once per cooldown, and reports it nowhere else", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("exceeded the compute time quota");

    expect(reportDatabaseCapacityExhausted({
      error,
      stage: "sign_in",
      requestId: "request-1",
    })).toBe(true);
    expect(reportDatabaseCapacityExhausted({
      error,
      stage: "sign_in",
      requestId: "request-2",
    })).toBe(false);

    expect(consoleError).toHaveBeenCalledOnce();
    expect(String(consoleError.mock.calls[0]?.[0])).toContain('"event":"database_capacity_exhausted"');
  });
});
