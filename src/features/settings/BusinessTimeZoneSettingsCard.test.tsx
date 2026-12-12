import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BusinessTimeZoneSettingsCard } from "./BusinessTimeZoneSettingsCard";
import { BusinessProvider } from "@/context/BusinessContext";
import { setFormatOverride } from "@/lib/formats";
import { queryClient } from "@/lib/query-client";

/** The local service: the settings hold `timeZone`, which settings.updateTimeZone changes. */
let timeZone = "America/Los_Angeles";
const updates: unknown[] = [];
beforeEach(() => {
  timeZone = "America/Los_Angeles";
  updates.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/settings.updateTimeZone")) {
        updates.push(JSON.parse(String(init.body)));
        ({ timeZone } = JSON.parse(String(init.body)));
      }
      return Response.json({ timeZone, version: 1 });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  setFormatOverride(null);
  queryClient.clear();
});

describe("Business time zone setting", () => {
  it("shows the business file's zone and its today, and saves another one, which today then follows", async () => {
    const user = userEvent.setup();
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z")); // 23:30 on 30 November in Los Angeles
    render(
      <QueryClientProvider client={queryClient}>
        <BusinessProvider>
          <BusinessTimeZoneSettingsCard />
        </BusinessProvider>
      </QueryClientProvider>,
    );

    const select = screen.getByRole("combobox", { name: "Time zone" });
    expect(await screen.findByText("Monday, November 30, 2026")).toBeInTheDocument();
    expect(select).toHaveTextContent("America/Los_Angeles");

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Pacific/Auckland" }));

    expect(await screen.findByText("Tuesday, December 1, 2026")).toBeInTheDocument();
    expect(updates).toEqual([expect.objectContaining({ timeZone: "Pacific/Auckland", expectedVersion: 1 })]);
  });
});
