import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createIdleLock } from "./idle-lock";

const MINUTE = 60_000;

describe("idle lock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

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

  it("applies a new idle period at once, counting from the change", () => {
    const onIdle = vi.fn();
    const idle = createIdleLock(15 * MINUTE, onIdle);
    idle.arm();
    vi.advanceTimersByTime(10 * MINUTE);

    idle.setPeriod(1 * MINUTE);
    vi.advanceTimersByTime(1 * MINUTE - 1);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);

    // The next unlock arms it with the new period too.
    idle.arm();
    vi.advanceTimersByTime(1 * MINUTE);
    expect(onIdle).toHaveBeenCalledTimes(2);
  });

  it("does not start counting when the period changes while locked", () => {
    const onIdle = vi.fn();
    const idle = createIdleLock(15 * MINUTE, onIdle);
    idle.setPeriod(1 * MINUTE);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(onIdle).not.toHaveBeenCalled();
  });
});
