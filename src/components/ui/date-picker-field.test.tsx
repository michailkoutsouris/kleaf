import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { setBusinessTimeZone, setFormatOverride } from "@/lib/formats";

afterEach(() => setFormatOverride(null));

async function openPicker(value: string) {
  const user = userEvent.setup();
  render(<DatePickerField valueType="string" value={value} onChange={() => {}} />);
  await user.click(screen.getByRole("button"));
  return screen.getByRole("grid");
}

const weekdays = (grid: HTMLElement) =>
  within(grid)
    .getAllByRole("columnheader", { hidden: true })
    .map((header) => header.getAttribute("aria-label"));

describe("date pickers follow the format locale", () => {
  it("start the week on Monday and show the date day-first for de-DE", async () => {
    setFormatOverride("de-DE");
    const grid = await openPicker("2026-11-25");

    expect(weekdays(grid)[0]).toBe("Montag");
    expect(screen.getAllByRole("button", { name: /25\. November 2026/ }).length).toBeGreaterThan(0);
  });

  it("opens with focus on the chosen day, so the arrow keys move through days", async () => {
    setFormatOverride("en-US");
    await openPicker("2026-11-25");

    expect(document.activeElement).toHaveAccessibleName(/November 25, 2026, selected/);
  });

  it("start the week on Monday for el-GR", async () => {
    setFormatOverride("el-GR");
    expect(weekdays(await openPicker("2026-11-25"))[0]).toBe("Δευτέρα");
  });

  it("start the week on Sunday and show the date month-first for en-US", async () => {
    setFormatOverride("en-US");
    const grid = await openPicker("2026-11-25");

    expect(weekdays(grid)[0]).toBe("Sunday");
    expect(screen.getAllByRole("button", { name: /November 25, 2026/ }).length).toBeGreaterThan(0);
  });
});

// A fixed clock at 23:30 on 30 November in the business time zone, which is
// already 1 December in UTC and on a computer set to UTC.
describe("date pickers' today is the business time zone's", () => {
  const computerZone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    setBusinessTimeZone(null);
    process.env.TZ = computerZone;
  });

  it.each([
    { zone: "America/Los_Angeles", now: "2026-12-01T07:30:00Z", today: "Monday, November 30, 2026" },
    { zone: "Pacific/Auckland", now: "2026-11-30T10:30:00Z", today: "Monday, November 30, 2026" },
    { zone: "Pacific/Auckland", now: "2026-11-30T11:30:00Z", today: "Tuesday, December 1, 2026" }, // 00:30 there
  ])("marks $today as today in $zone at $now", async ({ zone, now, today }) => {
    process.env.TZ = "UTC";
    setFormatOverride("en-US");
    setBusinessTimeZone(zone);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));

    const grid = await openPicker("");

    expect(within(grid).getByRole("button", { name: `Today, ${today}` })).toBeInTheDocument();
  });
});

describe("every calendar picker ends on Today", () => {
  afterEach(() => {
    vi.useRealTimers();
    setBusinessTimeZone(null);
  });

  const at = (now: string) => {
    setFormatOverride("en-US");
    setBusinessTimeZone("Europe/Athens");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
  };

  it("picks the business's today and closes", async () => {
    at("2026-11-30T10:00:00Z");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DatePickerField valueType="string" value="2026-01-15" onChange={onChange} />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Today" }));

    expect(onChange).toHaveBeenCalledWith("2026-11-30");
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("cannot pick today when the field refuses it", async () => {
    at("2026-11-30T10:00:00Z");
    const user = userEvent.setup();
    render(
      <DatePickerField
        valueType="string"
        value=""
        onChange={() => {}}
        disabledDates={(date) => date.getDate() === 30}
      />,
    );
    await user.click(screen.getByRole("button"));

    expect(screen.getByRole("button", { name: "Today" })).toBeDisabled();
  });

  it("ends a started range on today", async () => {
    at("2026-11-30T10:00:00Z");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateRangePicker value={{ from: "2026-11-02", to: "2026-11-02" }} onChange={onChange} />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Today" }));

    expect(onChange).toHaveBeenCalledWith({ from: "2026-11-02", to: "2026-11-30" });
  });

  it.each([
    [{ from: "2026-11-30", to: "2026-11-30" }, { from: "2026-11-30", to: "2026-11-30" }],
    [{ to: "2026-11-02" }, { from: "2026-11-02", to: "2026-11-30" }],
  ])("never clears the range %o, gives %o", async (value, expected) => {
    at("2026-11-30T10:00:00Z");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateRangePicker value={value} onChange={onChange} />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Today" }));

    expect(onChange).toHaveBeenCalledWith(expected);
  });
});
