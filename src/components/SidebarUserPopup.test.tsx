import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import { AboutSettingsCard } from "@/components/AboutDialog";
import { PreferencesSettingsCard } from "@/components/settings/PreferencesSettingsCard";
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
          <Routes>
            <Route path="/dashboard" element={<SidebarUserPopup />} />
            <Route path="/settings/organization" element={<><PreferencesSettingsCard /><AboutSettingsCard /></>} />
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
    expect(screen.queryByRole("button", { name: /preferences|report an issue|about kleaf/i })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
  }

  it("changes the master key and includes the appearance controls", async () => {
    await openSettings();
    const ctrl = screen.getByRole("radio", { name: "Ctrl" });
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
      expect(within(about).getByRole("img", { name: "kleaf" })).toHaveAttribute("src", "/logo-light.png");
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
    await openSettings();
    await userEvent.click(screen.getByRole("combobox", { name: "Language" }));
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
