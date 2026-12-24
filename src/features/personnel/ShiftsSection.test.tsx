import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShiftsSection } from "./ShiftsSection";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const shift = (id: string, date: string, startTime: string, endTime: string) =>
  ({ id, version: 1, personnelId: "PER-1", personName: "Maria Papadaki", date, startTime, endTime, breakMinutes: 0, hours: 8, notes: null });

describe("the shift dialog's double booking warning", () => {
  afterEach(() => vi.useRealTimers());

  it("names the shift this one runs into, a night's too, until the day moves, and never stops the save", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T10:00:00Z") });
    const night = shift("WSH-1", "2026-12-28", "22:00", "06:00");
    const early = shift("WSH-2", "2026-12-29", "05:00", "13:00");
    const service = serveRpc({ "shifts.listShifts": ({ from, to }) => [night, early].filter(({ date }) => date >= from && date <= to), "shifts.upsertShift": early });
    const user = userEvent.setup();
    renderInApp(<ShiftsSection personnel={[]} />, { business: { timeZone: "Europe/Athens" } });
    const edit = async () => user.click((await screen.findAllByRole("button", { name: "Edit shift" }))[1]);

    await edit();
    const warning = await screen.findByText("Maria Papadaki already has a shift at that time: Mon, Dec 28, 22:00–06:00.");
    expect(screen.getByRole("button", { name: /^Start/ })).toHaveAccessibleDescription(expect.stringContaining(warning.textContent!));
    // The day before to the day after, of one person.
    expect(service.sent("shifts.listShifts").at(-1)).toEqual({ from: "2026-12-28", to: "2026-12-30", personnelId: "PER-1" });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("shifts.upsertShift")).toMatchObject({ id: "WSH-2", startTime: "05:00" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await edit();
    await screen.findByText(/already has a shift at that time/);
    await user.click(screen.getByRole("button", { name: /^Date/ }));
    await user.click(screen.getByRole("button", { name: /December 31, 2026/ }));
    await waitFor(() => expect(screen.queryByText(/already has a shift at that time/)).toBeNull());
  });
});
