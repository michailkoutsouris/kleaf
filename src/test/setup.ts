import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import { setPreference } from "@/lib/preferences";

if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

if (typeof globalThis.ResizeObserver === "undefined") {
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  globalThis.ResizeObserver = ResizeObserver;
}

if (typeof Element !== "undefined") {
  // jsdom lacks scrolling and pointer capture, which Radix Select and the dividers call.
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
}

// jsdom doesn't ship a real canvas implementation. Some app code uses
// `canvas.getContext("2d")` purely for text measurement and gracefully
// falls back when the context is unavailable; stub it out here so tests
// don't print `not implemented` warnings to stderr.
if (
  typeof HTMLCanvasElement !== "undefined" &&
  HTMLCanvasElement.prototype.getContext
) {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function patchedGetContext(
    this: HTMLCanvasElement,
    ...args: Parameters<typeof originalGetContext>
  ) {
    const [contextId] = args;
    if (contextId === "2d") {
      return null;
    }
    return originalGetContext.apply(this, args);
  } as typeof originalGetContext;
}

// Each test starts from a fresh window: nothing remembered, no marks on <html>.
// The query cache is cleared by test/render.tsx, which provides it: importing
// query-client here would read the desktop bridge before a test stubs it.
afterEach(() => {
  cleanup();
  // Back to following the computer's language (English in jsdom); setPreference also tells the hooks that read it.
  setPreference("language", null);
  // A file on the node environment (PDF rendering) has neither.
  if (typeof localStorage !== "undefined") localStorage.clear();
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    for (const { name } of [...root.attributes]) root.removeAttribute(name);
  }
});
