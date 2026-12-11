import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { BusinessTimeZoneSettingsCard } from "@/components/settings/BusinessTimeZoneSettingsCard";
import { BusinessProvider } from "@/context/BusinessContext";
import { setFormatOverride } from "@/lib/formats";

const saveBusinessTimeZoneMock = vi.hoisted(() => vi.fn());
// The settings read: a save changes it, as the refresh after a write would.
const settings = vi.hoisted(() => {
  let current = { timeZone: "America/Los_Angeles" };
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next: { timeZone: string }) => {
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("@/lib/rpc-hooks", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useRpcQuery: () => ({ data: useSyncExternalStore(settings.subscribe, settings.get) }) };
});
vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/settings-storage", () => ({
  saveBusinessTimeZone: (...args: unknown[]) => saveBusinessTimeZoneMock(...args),
}));

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

afterEach(() => {
  vi.useRealTimers();
  setFormatOverride(null);
  settings.set({ timeZone: "America/Los_Angeles" });
});

describe("Business time zone setting", () => {
  it("shows the business file's zone and its today, and saves another one, which today then follows", async () => {
    const user = userEvent.setup();
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z")); // 23:30 on 30 November in Los Angeles
    saveBusinessTimeZoneMock.mockImplementation(async (timeZone: string) => {
      settings.set({ timeZone });
      return { timeZone, version: 2 };
    });
    render(
      <BusinessProvider>
        <BusinessTimeZoneSettingsCard />
      </BusinessProvider>,
    );

    const select = screen.getByRole("combobox", { name: "Time zone" });
    expect(select).toHaveTextContent("America/Los_Angeles");
    expect(screen.getByText("Monday, November 30, 2026")).toBeInTheDocument();

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Pacific/Auckland" }));

    expect(saveBusinessTimeZoneMock).toHaveBeenCalledWith("Pacific/Auckland");
    expect(await screen.findByText("Tuesday, December 1, 2026")).toBeInTheDocument();
  });
});
