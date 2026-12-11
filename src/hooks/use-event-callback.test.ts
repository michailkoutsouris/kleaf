import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useEventCallback } from "./use-event-callback";

describe("useEventCallback", () => {
  it("keeps one identity and runs the latest render's handler", () => {
    const { result, rerender } = renderHook(({ value }) => useEventCallback(() => value), {
      initialProps: { value: 1 },
    });
    const first = result.current;
    rerender({ value: 2 });
    expect(result.current).toBe(first);
    act(() => undefined);
    expect(result.current()).toBe(2);
  });
});
