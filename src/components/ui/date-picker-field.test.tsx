import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { DatePickerField } from "@/components/ui/date-picker-field";
import { setFormatOverride } from "@/lib/formats";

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
