import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setLanguage, t, useLanguage } from "@/lib/i18n";
import { getPreference, setPreference, setTheme, usePreference } from "@/lib/preferences";
import { computerLanguages } from "@/shared/desktop-contract";
import { documentMarks, parsePreference, preferenceKey } from "@/shared/preferences";

afterEach(() => {
  localStorage.clear();
  setPreference("theme", "light");
  setPreference("corners", "rounded");
  setPreference("discreet", false);
});

describe("the preferences store", () => {
  it("applies a change to <html> at once and keeps it on this computer", () => {
    setTheme("dark");
    setPreference("corners", "sharp");
    setPreference("discreet", true);
    setLanguage("el");

    const root = document.documentElement;
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("sharp")).toBe(true);
    expect(root.hasAttribute("data-discreet")).toBe(true);
    expect(root.lang).toBe("el");
    expect(localStorage.getItem(preferenceKey("theme"))).toBe(JSON.stringify("dark"));
    expect(localStorage.getItem(preferenceKey("language"))).toBe(JSON.stringify("el"));
  });

  it("reads a damaged or unknown value as the default", () => {
    localStorage.setItem(preferenceKey("theme"), "{not json");
    expect(getPreference("theme")).toBe("light");
    localStorage.setItem(preferenceKey("masterKey"), JSON.stringify("shift"));
    expect(getPreference("masterKey")).toBe("alt");
  });

  it("removes a key set back to its default", () => {
    setPreference("sidebarCollapsed", true);
    setPreference("sidebarCollapsed", false);
    expect(localStorage.getItem(preferenceKey("sidebarCollapsed"))).toBeNull();
  });

  it("re-renders a reader on a change without remounting it", () => {
    let mounts = 0;
    function Reader() {
      const theme = usePreference("theme");
      useLanguage();
      if (mounts === 0) mounts += 1;
      return <p>{`${theme} ${t("Settings")}`}</p>;
    }
    render(<Reader />);
    act(() => {
      setTheme("system");
      setLanguage("el");
    });
    expect(screen.getByText("system Ρυθμίσεις")).toBeInTheDocument();
    expect(mounts).toBe(1);
  });
});

describe("the marks on <html>", () => {
  it("follow the desktop shell's languages, the list its menus use, before the browser's", () => {
    vi.stubGlobal("kleafDesktop", { systemLanguages: ["de-DE", "en-US"] });
    try {
      expect(computerLanguages()).toEqual(["de-DE", "en-US"]);
      const marks = documentMarks((name) => parsePreference(name, null), { dark: true, languages: computerLanguages() });
      expect(marks).toMatchObject({ sharp: false, language: "de", discreet: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
