import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DateTimePickerField, TimePickerField } from "@/components/ui/datetime-picker-field";
import { setFormatOverride } from "@/lib/formats";
import { businessWrapper } from "@/test/business";

afterEach(() => setFormatOverride(null));

async function openPicker(value: string, timeZone?: string) {
  const user = userEvent.setup();
  render(<DatePickerField value={value} onChange={() => {}} />, { wrapper: businessWrapper({ timeZone }) });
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
    process.env.TZ = computerZone;
  });

  it.each([
    { zone: "America/Los_Angeles", now: "2026-12-01T07:30:00Z", today: "Monday, November 30, 2026" },
    { zone: "Pacific/Auckland", now: "2026-11-30T10:30:00Z", today: "Monday, November 30, 2026" },
    { zone: "Pacific/Auckland", now: "2026-11-30T11:30:00Z", today: "Tuesday, December 1, 2026" }, // 00:30 there
  ])("marks $today as today in $zone at $now", async ({ zone, now, today }) => {
    process.env.TZ = "UTC";
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));

    const grid = await openPicker("", zone);

    expect(within(grid).getByRole("button", { name: `Today, ${today}` })).toBeInTheDocument();
  });
});

describe("every calendar picker ends on Today", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const athens = { wrapper: businessWrapper({ timeZone: "Europe/Athens" }) };

  const at = (now: string) => {
    setFormatOverride("en-US");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
  };

  it("picks the business's today and closes", async () => {
    at("2026-11-30T10:00:00Z");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DatePickerField value="2026-01-15" onChange={onChange} />, athens);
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
        value=""
        onChange={() => {}}
        disabledDates={(date) => date.getDate() === 30}
      />,
      athens,
    );
    await user.click(screen.getByRole("button"));

    expect(screen.getByRole("button", { name: "Today" })).toBeDisabled();
  });

  it("ends a started range on today", async () => {
    at("2026-11-30T10:00:00Z");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateRangePicker value={{ from: "2026-11-02", to: "2026-11-02" }} onChange={onChange} />, athens);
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
    render(<DateRangePicker value={value} onChange={onChange} />, athens);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByRole("button", { name: "Today" }));

    expect(onChange).toHaveBeenCalledWith(expected);
  });
});

describe("an optional date clears", () => {
  it("offers Clear only when clearable and set, and gives an empty string", async () => {
    setFormatOverride("en-US");
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <DatePickerField value="2027-09-15" onChange={onChange} aria-label="Expiry date" clearable />,
    );
    // A label names the trigger without hiding the chosen date.
    await user.click(screen.getByRole("button", { name: "Expiry date, September 15, 2027" }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");

    rerender(<DatePickerField value="2027-09-15" onChange={onChange} aria-label="Expiry date" />);
    await user.click(screen.getByRole("button", { name: /Expiry date/ }));
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
  });
});

describe("the time picker", () => {
  // jsdom has no element scrolling; the columns centre a picked value with it.
  Element.prototype.scrollTo ??= () => {};

  it("shows the time in the format locale and gives HH:mm", async () => {
    setFormatOverride("en-US");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<TimePickerField value="17:05" onChange={onChange} aria-label="End" />);
    const trigger = screen.getByRole("button", { name: "End, 5:05 PM" });
    expect(trigger).toHaveTextContent("5:05 PM");

    await user.click(trigger);
    // It opens on the chosen hour, so the keys start there.
    expect(document.activeElement).toHaveTextContent("17");
    const minutes = screen.getByLabelText("Minute");
    await user.click(within(minutes).getByRole("option", { name: "30" }));
    expect(onChange).toHaveBeenLastCalledWith("17:30");
    const hours = screen.getByLabelText("Hour");
    await user.click(within(hours).getByRole("option", { name: "08" }));
    expect(onChange).toHaveBeenLastCalledWith("08:05");
  });

  it("starts an empty time from the default for the column not picked", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<TimePickerField value="" onChange={onChange} aria-label="Start" />);
    expect(screen.getByRole("button", { name: "Start" })).toHaveTextContent("Pick a time");

    await user.click(screen.getByRole("button", { name: "Start" }));
    // It opens on the default hour, not midnight.
    expect(document.activeElement).toHaveTextContent("09");
    await user.click(within(screen.getByLabelText("Hour")).getByRole("option", { name: "14" }));
    expect(onChange).toHaveBeenLastCalledWith("14:00");
  });

  it("is a listbox per column: one Tab stop, arrows and typed digits pick", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<TimePickerField value="23:00" onChange={onChange} aria-label="End" />);
    await user.click(screen.getByRole("button", { name: /End/ }));
    const hours = screen.getByRole("listbox", { name: "Hour" });
    expect(within(hours).getByRole("option", { name: "23" })).toHaveAttribute("aria-selected", "true");
    expect(within(hours).getAllByRole("option").filter((o) => o.tabIndex === 0)).toHaveLength(1);

    await user.keyboard("{ArrowDown}");
    expect(onChange).toHaveBeenLastCalledWith("00:00");
    expect(document.activeElement).toHaveTextContent("00");
    rerender(<TimePickerField value="00:00" onChange={onChange} aria-label="End" />);
    await user.keyboard("18");
    expect(onChange).toHaveBeenLastCalledWith("18:00");
    expect(document.activeElement).toHaveTextContent("18");
  });

  it("adds the chosen value to an outside label's name as its description", () => {
    setFormatOverride("en-US");
    render(
      <>
        <label htmlFor="t">Start</label>
        <TimePickerField id="t" value="09:30" onChange={() => {}} />
        <label htmlFor="d">From</label>
        <DatePickerField id="d" value="2026-05-01" onChange={() => {}} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Start" })).toHaveAccessibleDescription("9:30 AM");
    expect(screen.getByRole("button", { name: "From" })).toHaveAccessibleDescription("May 1, 2026");
  });

  it("describes a picker named by its own label (no id) with the chosen value", () => {
    setFormatOverride("en-US");
    render(
      <>
        <DatePickerField label="Due" value="2026-05-01" onChange={() => {}} />
        <DateTimePickerField label="Ends" value="2026-05-01T09:30" onChange={() => {}} />
        <TimePickerField label="Opens" value="09:30" onChange={() => {}} />
        <DateRangePicker label="Period" value={{ from: "2026-05-01", to: "2026-05-03" }} onChange={() => {}} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Due" })).toHaveAccessibleDescription("May 1, 2026");
    expect(screen.getByRole("button", { name: "Ends" })).toHaveAccessibleDescription(/May 1, 2026.*9:30/);
    expect(screen.getByRole("button", { name: "Opens" })).toHaveAccessibleDescription("9:30 AM");
    expect(screen.getByRole("button", { name: "Period" })).toHaveAccessibleDescription(/May 1, 2026 – May 3, 2026/);
  });

  it("clears a date-time to an empty string when clearable", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateTimePickerField value="2026-05-01T09:30" onChange={onChange} aria-label="End" clearable />);
    await user.click(screen.getByRole("button", { name: /^End, / }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("clears to an empty string only when clearable", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<TimePickerField value="12:30" onChange={onChange} aria-label="Break start" clearable />);
    await user.click(screen.getByRole("button", { name: /Break start/ }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenCalledWith("");

    rerender(<TimePickerField value="12:30" onChange={onChange} aria-label="Start" />);
    await user.click(screen.getByRole("button", { name: /Start/ }));
    expect(screen.queryByRole("button", { name: "Clear" })).not.toBeInTheDocument();
  });
});
