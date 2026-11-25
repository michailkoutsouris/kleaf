import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { BusinessTimeZoneSettingsCard } from "@/components/settings/BusinessTimeZoneSettingsCard";
import { businessToday, setBusinessTimeZone, setFormatOverride } from "@/lib/formats";

const saveBusinessTimeZoneMock = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => ({ timeZone: "America/Los_Angeles" }));

vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: settings }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/storage", () => ({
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
  setBusinessTimeZone(null);
  setFormatOverride(null);
});

describe("Business time zone setting", () => {
  it("shows the business file's zone and its today, and saves another one, which today then follows", async () => {
    const user = userEvent.setup();
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T07:30:00Z")); // 23:30 on 30 November in Los Angeles
    setBusinessTimeZone("America/Los_Angeles");
    saveBusinessTimeZoneMock.mockResolvedValue({ timeZone: "Pacific/Auckland", version: 2 });
    render(<BusinessTimeZoneSettingsCard />);

    const select = screen.getByRole("combobox", { name: "Time zone" });
    expect(select).toHaveTextContent("America/Los_Angeles");
    expect(screen.getByText("Today in this time zone: Monday, November 30, 2026")).toBeInTheDocument();

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Pacific/Auckland" }));

    expect(saveBusinessTimeZoneMock).toHaveBeenCalledWith("Pacific/Auckland");
    expect(await screen.findByText("Today in this time zone: Tuesday, December 1, 2026")).toBeInTheDocument();
    expect(businessToday()).toBe("2026-12-01");
  });
});
