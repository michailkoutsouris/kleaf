import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { setLanguage, t, useLanguage } from "@/lib/i18n";
import { getPreference, setPreference, setTheme, usePreference } from "@/lib/preferences";
import { migratePreferences, preferenceKey, PREFERENCES_VERSION } from "@/shared/preferences";

afterEach(() => {
  localStorage.clear();
  setLanguage("en");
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

describe("migratePreferences", () => {
  it("moves a window's keys from before version 1 into the one scheme, once", () => {
    localStorage.setItem("kleaf:visual-preferences", JSON.stringify({ theme: "dark", borderRadius: "sharp", updatedAt: 1 }));
    localStorage.setItem("language", "de");
    localStorage.setItem("discreetMode", "on");
    localStorage.setItem("kleaf_master_key", "meta");
    localStorage.setItem("kleaf_sidebar_collapsed", "1");
    localStorage.setItem("kleaf_sidebar_width", "300");
    localStorage.setItem("kleaf_sidebar_pins", JSON.stringify(["/dashboard", "/operations/sales"]));
    localStorage.setItem("kleaf_operations_calendar_view", "listWeek");
    localStorage.setItem("kleaf_operations_calendar_layout_v1:timeGridWeek", JSON.stringify({ cols: { a: 100 }, rows: {} }));
    localStorage.setItem("kleaf:appointments:schedule", JSON.stringify({ view: "week", dragLocked: true }));

    migratePreferences(localStorage);

    expect(getPreference("theme")).toBe("dark");
    expect(getPreference("corners")).toBe("sharp");
    expect(getPreference("language")).toBe("de");
    expect(getPreference("discreet")).toBe(true);
    expect(getPreference("masterKey")).toBe("meta");
    expect(getPreference("sidebarCollapsed")).toBe(true);
    expect(getPreference("sidebarWidth")).toBe(300);
    expect(getPreference("sidebarPins")).toEqual(["/dashboard", "/operations/sales"]);
    expect(getPreference("calendarView")).toBe("listWeek");
    expect(getPreference("calendarLayout")).toEqual({});
    expect(localStorage.getItem("kleaf_operations_calendar_layout_v1:timeGridWeek")).toBeNull();
    expect(getPreference("appointmentSchedule")).toEqual({ view: "week", interactionMode: "locked" });
    expect(localStorage.getItem("language")).toBeNull();
    expect(localStorage.getItem("kleaf:preferences-version")).toBe(String(PREFERENCES_VERSION));

    // A key written the old way after the move is not taken again.
    localStorage.setItem("language", "fr");
    migratePreferences(localStorage);
    expect(getPreference("language")).toBe("de");
  });
});
