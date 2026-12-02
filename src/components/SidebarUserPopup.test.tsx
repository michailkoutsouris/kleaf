import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import { KeyboardMacroProvider } from "@/context/KeyboardMacroContext";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { getLanguage, LANGUAGES, setLanguage } from "@/lib/i18n";

function renderPopup() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <UserPreferencesSyncProvider>
        <Routes>
          <Route path="/dashboard" element={<KeyboardMacroProvider><SidebarUserPopup /></KeyboardMacroProvider>} />
          <Route path="/settings/organization" element={<p>Business profile page</p>} />
        </Routes>
      </UserPreferencesSyncProvider>
    </MemoryRouter>,
  );
}

describe("SidebarUserPopup", () => {
  beforeEach(() => {
    setLanguage("en");
    window.localStorage.removeItem("korvin:visual-preferences");
  });

  it("offers no subscription, billing or plan entry", async () => {
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "Preferences" }));

    expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    const ctrl = screen.getByRole("radio", { name: "Ctrl" });
    await user.click(ctrl);
    expect(ctrl).toHaveAttribute("aria-checked", "true");
  });

  it("offers preferences and the business profile, with no account, notification or sign-out entries", async () => {
    const user = userEvent.setup();
    renderPopup();

    expect(screen.queryByRole("button", { name: "Notifications" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Preferences" }));

    expect(screen.getByRole("button", { name: "Dark mode" })).toBeEnabled();
    expect(screen.queryByRole("menuitem", { name: /account|logout|notifications/i })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("link", { name: "Settings" }));
    expect(screen.getByText("Business profile page")).toBeInTheDocument();
  });

  it("reports an issue on the public tracker's new-issue page, with the app version, sending nothing itself", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "Report an issue" }));

    expect(open).toHaveBeenCalledTimes(1);
    const url = new URL(String(open.mock.calls[0][0]));
    expect(`${url.origin}${url.pathname}`).toBe("https://github.com/michailkoutsouris/lm-korvin/issues/new");
    expect(url.searchParams.get("body")).toContain("LM Korvin version: test");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the app version and the releases address as plain text in About, and checks for no update", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "About LM Korvin" }));

    const about = await screen.findByRole("dialog", { name: "About LM Korvin" });
    expect(within(about).getByText("test")).toBeInTheDocument();
    expect(within(about).getByText("https://github.com/michailkoutsouris/lm-korvin/releases")).toBeInTheDocument();
    expect(within(about).queryByRole("link")).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lists every language by its own name and marks German, French, Spanish and Italian beta", async () => {
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "Preferences" }));

    expect(screen.getAllByRole("menuitemradio").map((option) => option.textContent)).toEqual([
      "Ελληνικά",
      "English",
      "DeutschBeta",
      "FrançaisBeta",
      "EspañolBeta",
      "ItalianoBeta",
    ]);
  });

  it("marks a language beta exactly while its native-speaker review is pending", async () => {
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "Preferences" }));

    const beta = screen
      .getAllByRole("menuitemradio")
      .filter((option) => within(option).queryByText("Beta"))
      .map((option) => option.querySelector("[lang]")?.getAttribute("lang"));
    const pending = Object.entries(LANGUAGES)
      .filter(([, { review }]) => "pending" in review)
      .map(([code]) => code);
    expect(beta).toEqual(pending);
  });

  it("switches the interface to the chosen language", async () => {
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole("button", { name: "Preferences" }));
    await user.click(screen.getByRole("menuitemradio", { name: /^Italiano/ }));

    expect(getLanguage()).toBe("it");
    expect(localStorage.getItem("language")).toBe("it");
    expect(screen.getByRole("link", { name: "Impostazioni" })).toBeInTheDocument();
  });
});
