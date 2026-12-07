import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { AboutSettingsCard } from "@/components/AboutDialog";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { getLanguage, LANGUAGES, setLanguage } from "@/lib/i18n";

beforeAll(() => {
  HTMLElement.prototype.hasPointerCapture ??= () => false;
  HTMLElement.prototype.setPointerCapture ??= () => {};
  HTMLElement.prototype.releasePointerCapture ??= () => {};
});

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <UserPreferencesSyncProvider>
        <KeyboardMacroProvider>
          <SidebarUserPopup />
          <Routes>
            <Route path="/dashboard" element={null} />
            <Route path="/settings/organization" element={<AboutSettingsCard />} />
          </Routes>
        </KeyboardMacroProvider>
      </UserPreferencesSyncProvider>
    </MemoryRouter>,
  );
}

describe("Settings controls", () => {
  beforeEach(() => {
    setLanguage("en");
    window.localStorage.removeItem("korvin:visual-preferences");
  });

  async function openSettings() {
    renderSettings();
    expect(screen.queryByRole("dialog", { name: "Preferences" })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
  }

  async function openPreferences() {
    renderSettings();
    await userEvent.click(screen.getByRole("button", { name: "Preferences" }));
    return screen.getByRole("dialog", { name: "Preferences" });
  }

  it("changes the master key and includes the appearance controls in a separate popup", async () => {
    const popup = await openPreferences();
    const ctrl = within(popup).getByRole("radio", { name: "Ctrl" });
    await userEvent.click(ctrl);
    expect(ctrl).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Dark mode" })).toBeEnabled();
  });

  it("reports an issue with the app version and displays the release address", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      await openSettings();
      const about = screen.getByRole("region", { name: "About kleaf" });
      expect(within(about).getByRole("img", { name: "kleaf" })).toHaveAttribute("src", "/logo-light.svg");
      expect(within(about).getByText("test")).toBeInTheDocument();
      expect(within(about).getByText("https://github.com/michailkoutsouris/kleaf/releases")).toBeInTheDocument();
      await userEvent.click(within(about).getByRole("button", { name: "Report an issue" }));
      expect(open).toHaveBeenCalledTimes(1);
      const url = new URL(String(open.mock.calls[0][0]));
      expect(`${url.origin}${url.pathname}`).toBe("https://github.com/michailkoutsouris/kleaf/issues/new");
      expect(url.searchParams.get("body")).toContain("kleaf version: test");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("lists languages by their own names, shows beta status and changes the interface", async () => {
    const popup = await openPreferences();
    await userEvent.click(within(popup).getByRole("combobox", { name: "Language" }));
    const options = screen.getAllByRole("option");
    expect(options.map(option => option.querySelector("[lang]")?.textContent)).toEqual(
      Object.values(LANGUAGES).map(language => language.name),
    );
    expect(options.filter(option => within(option).queryByText("Beta")).map(option => option.querySelector("[lang]")?.getAttribute("lang"))).toEqual(
      Object.entries(LANGUAGES).filter(([, language]) => "pending" in language.review).map(([code]) => code),
    );
    await userEvent.click(screen.getByRole("option", { name: /^Italiano/ }));
    expect(getLanguage()).toBe("it");
    expect(localStorage.getItem("language")).toBe("it");
  });
});
