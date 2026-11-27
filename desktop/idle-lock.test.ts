import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createIdleLock, isPersonInput } from "./idle-lock";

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

// Regression (the idle-lock e2e test's flakiness): a window opening or closing over the
// resting pointer sent these to the window beneath, which restarted the idle period, so
// with other windows coming and going the app locked late or never. Shapes as Electron 45
// reported them on macOS.
describe("input that keeps the app unlocked", () => {
  const resting = { clickCount: 0, movementX: 0, movementY: 0, button: "none", globalX: 483.6, globalY: 567.2, x: 300.6, y: 268.2 };

  it("is the person's: keys, clicks, scrolling and a pointer that moves", () => {
    expect(isPersonInput({ type: "keyDown" })).toBe(true);
    expect(isPersonInput({ ...resting, type: "mouseDown" })).toBe(true);
    expect(isPersonInput({ ...resting, type: "mouseWheel" })).toBe(true);
    expect(isPersonInput({ ...resting, type: "mouseMove", movementX: 3, movementY: -1 })).toBe(true);
  });

  it("is not a window passing over a resting pointer", () => {
    expect(isPersonInput({ ...resting, type: "mouseMove" })).toBe(false);
    expect(isPersonInput({ ...resting, type: "mouseLeave" })).toBe(false);
    expect(isPersonInput({ ...resting, type: "mouseEnter" })).toBe(false);
  });
});
