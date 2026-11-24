import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

import { setLanguage } from "@/lib/i18n";

setLanguage("en");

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

const versionGlobal = globalThis as typeof globalThis & {
  __APP_VERSION__?: string;
};

if (typeof versionGlobal.__APP_VERSION__ === "undefined") {
  versionGlobal.__APP_VERSION__ = "test";
}

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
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

afterEach(() => {
  cleanup();
});
