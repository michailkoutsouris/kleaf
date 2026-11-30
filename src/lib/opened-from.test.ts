import { afterEach, describe, expect, it, vi } from "vitest";

import { openedFromOffset, setOpenedFrom } from "./opened-from";

describe("where a dialog opens from", () => {
  afterEach(() => vi.useRealTimers());

  it("starts toward the pointer that opened it, by a capped share of the distance", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });

    window.dispatchEvent(new MouseEvent("pointerdown", { clientX: 900, clientY: 100 }));
    // 400px right of centre and 300px above it: 8% of each.
    expect(openedFromOffset()).toEqual({ x: 32, y: -24 });

    window.dispatchEvent(new MouseEvent("pointerdown", { clientX: 0, clientY: 400 }));
    expect(openedFromOffset()).toEqual({ x: -36, y: 0 }); // capped

    const node = document.createElement("div");
    setOpenedFrom(node);
    expect(node.style.getPropertyValue("--korvin-from-x")).toBe("-36.0px");
    expect(node.style.getPropertyValue("--korvin-from-y")).toBe("0.0px");
  });

  it("forgets an interaction that is no longer what opened it", () => {
    vi.useFakeTimers();
    window.dispatchEvent(new MouseEvent("pointerdown", { clientX: 10, clientY: 10 }));
    vi.advanceTimersByTime(2000);
    expect(openedFromOffset()).toBeNull();
  });
});
