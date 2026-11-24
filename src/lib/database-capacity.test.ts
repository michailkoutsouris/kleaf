import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearDatabaseCapacityOutage,
  isDatabaseCapacityOutageActive,
  markDatabaseCapacityOutage,
  resetDatabaseCapacityOutageForTests,
  subscribeToDatabaseCapacityOutage,
} from "@/lib/database-capacity";

describe("database capacity outage state", () => {
  beforeEach(() => resetDatabaseCapacityOutageForTests());

  it("notifies subscribers only when the state changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToDatabaseCapacityOutage(listener);

    markDatabaseCapacityOutage();
    markDatabaseCapacityOutage();
    expect(isDatabaseCapacityOutageActive()).toBe(true);
    expect(listener).toHaveBeenCalledOnce();

    clearDatabaseCapacityOutage();
    expect(isDatabaseCapacityOutageActive()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
