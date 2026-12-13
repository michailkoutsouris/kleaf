import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BusinessTimeZoneSettingsCard } from "./BusinessTimeZoneSettingsCard";
import { BusinessProvider } from "@/context/BusinessContext";
import { setFormatOverride } from "@/lib/formats";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

/** The local service: the settings hold `timeZone`, which settings.updateTimeZone changes. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  let timeZone = "America/Los_Angeles";
  service = serveRpc({
    "settings.getSettings": () => ({ timeZone, version: 1 }),
    "settings.updateTimeZone": (args) => {
      ({ timeZone } = args);
      return { timeZone, version: 1 };
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  setFormatOverride(null);
});

describe("Business time zone setting", () => {
  it("shows the business file's zone and its today, and saves another one, which today then follows", async () => {
    const user = userEvent.setup();
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z")); // 23:30 on 30 November in Los Angeles
    renderInApp(
      <BusinessProvider>
        <BusinessTimeZoneSettingsCard />
      </BusinessProvider>,
    );

    const select = screen.getByRole("combobox", { name: "Time zone" });
    expect(await screen.findByText("Monday, November 30, 2026")).toBeInTheDocument();
    expect(select).toHaveTextContent("America/Los_Angeles");

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Pacific/Auckland" }));

    expect(await screen.findByText("Tuesday, December 1, 2026")).toBeInTheDocument();
    expect(service.sent("settings.updateTimeZone")).toEqual([expect.objectContaining({ timeZone: "Pacific/Auckland", expectedVersion: 1 })]);
  });
});
