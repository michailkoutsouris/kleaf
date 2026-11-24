import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createIdleLock, IDLE_LOCK_MS } from "./idle-lock";

const MINUTE = 60_000;

describe("idle lock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("defaults to 15 minutes", () => {
    expect(IDLE_LOCK_MS).toBe(15 * MINUTE);
  });

  it("locks once the period passes with no input, and input restarts the period", () => {
    const onIdle = vi.fn();
    const idle = createIdleLock(15 * MINUTE, onIdle);
    idle.arm();

    vi.advanceTimersByTime(14 * MINUTE);
    idle.touch();
    vi.advanceTimersByTime(14 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disarmed, as when the business file is already locked", () => {
    const onIdle = vi.fn();
    const idle = createIdleLock(15 * MINUTE, onIdle);
    idle.arm();
    idle.disarm();

    idle.touch();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });
});
