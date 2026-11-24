import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import SidebarUserPopup from "@/components/SidebarUserPopup";
import { setLanguage } from "@/lib/i18n";

function renderPopup() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <UserPreferencesSyncProvider>
        <Routes>
          <Route path="/dashboard" element={<SidebarUserPopup collapsed={false} />} />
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

    await user.click(screen.getByRole("button", { name: "Settings" }));

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Business profile"]);
  });

  it("offers preferences and the business profile, with no account, notification or sign-out entries", async () => {
    const user = userEvent.setup();
    renderPopup();

    expect(screen.queryByRole("button", { name: "Notifications" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));

    expect(screen.getByRole("button", { name: "Dark mode" })).toBeEnabled();
    expect(screen.queryByRole("menuitem", { name: /account|logout|notifications/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: "Business profile" }));
    expect(screen.getByText("Business profile page")).toBeInTheDocument();
  });
});
