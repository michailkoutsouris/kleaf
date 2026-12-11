import { afterEach, describe, expect, it, vi } from "vitest";

describe("desktop", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("tells the desktop shell the interface language at load and on every change", async () => {
    const setDesktopLanguage = vi.fn();
    vi.stubGlobal("kleafDesktop", { setLanguage: setDesktopLanguage });
    vi.resetModules();
    const { getLanguage, setLanguage } = await import("@/lib/i18n");
    await import("@/lib/desktop");
    expect(setDesktopLanguage).toHaveBeenCalledWith(getLanguage());

    setLanguage("fr");

    expect(setDesktopLanguage).toHaveBeenLastCalledWith("fr");
  });
});
