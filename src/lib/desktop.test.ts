import { afterEach, describe, expect, it, vi } from "vitest";

describe("desktop", () => {
  afterEach(() => vi.resetModules());

  it("tells the desktop shell the interface language at load and on every change", async () => {
    const setDesktopLanguage = vi.fn();
    vi.stubGlobal("kleafDesktop", { setLanguage: setDesktopLanguage });
    vi.resetModules();
    const { setLanguage } = await import("@/lib/i18n");
    const { currentLanguage } = await import("@/lib/preferences");
    await import("@/lib/desktop");
    expect(setDesktopLanguage).toHaveBeenCalledWith(currentLanguage());

    setLanguage("fr");

    expect(setDesktopLanguage).toHaveBeenLastCalledWith("fr");
  });
});
