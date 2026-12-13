import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * An event handler with one identity for the component's life that always runs
 * the latest render's code, so a memo (a table's columns) can list it without
 * rebuilding on every render. Call it from events only, never while rendering:
 * during a render it still holds the previous render's code.
 */
export function useEventCallback<Args extends unknown[], Result>(handler: (...args: Args) => Result) {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
