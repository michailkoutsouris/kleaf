import { beforeEach, describe, expect, it } from "vitest";

import {
  clearDatabaseCapacityCircuit,
  createDatabaseCapacityError,
  isDatabaseCapacityCircuitOpen,
  isNeonComputeQuotaError,
  openDatabaseCapacityCircuit,
  resetDatabaseCapacityStateForTests,
} from "../src/lib/database-capacity";

describe("database capacity contract", () => {
  beforeEach(() => resetDatabaseCapacityStateForTests());

  it("recognizes Neon's compute quota error through nested causes", () => {
    const cause = new Error(
      "Server error (HTTP status 402): Your project has exceeded the compute time quota.",
    );
    const wrapper = new Error("Failed to get session", { cause });

    expect(isNeonComputeQuotaError(wrapper)).toBe(true);
    expect(isNeonComputeQuotaError(new Error("Payment required (402)"))).toBe(false);
  });

  it("returns a non-retryable structured 503 without provider details", () => {
    const error = createDatabaseCapacityError(new Error("private provider text"));

    expect(error.toJSON()).toEqual({
      status: 503,
      code: "DATABASE_CAPACITY_EXHAUSTED",
      message:
        "The service is temporarily unavailable because database capacity has been reached. Please try again later.",
      retryable: false,
      requestId: undefined,
      details: {
        service: "database",
        recovery: "operator_action_required",
      },
    });
    expect(JSON.stringify(error.toJSON())).not.toContain("private provider text");
  });

  it("opens and clears the short server circuit", () => {
    openDatabaseCapacityCircuit(1_000);
    expect(isDatabaseCapacityCircuitOpen(1_001)).toBe(true);
    expect(isDatabaseCapacityCircuitOpen(301_001)).toBe(false);
    openDatabaseCapacityCircuit(1_000);
    clearDatabaseCapacityCircuit();
    expect(isDatabaseCapacityCircuitOpen(1_001)).toBe(false);
  });
});
