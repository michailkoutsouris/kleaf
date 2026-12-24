import { afterEach, describe, expect, it, vi } from "vitest";

import presetFile from "../../data/country-presets.json";

const presets = presetFile.presets;

// The desktop shell hands the computer's locale to the UI as
// `kleafDesktop.systemLocale` (desktop/preload.ts); the helper reads it on load.
async function formatsOn(systemLocale: string | undefined) {
  vi.stubGlobal("kleafDesktop", systemLocale === undefined ? undefined : { systemLocale, setLanguage: () => {} });
  vi.resetModules();
  return import("@/lib/formats");
}

const NOV_25 = new Date(2026, 10, 25, 14, 5);

afterEach(() => {
  localStorage.clear();
});

describe("formats follow the computer's locale", () => {
  it("formats numbers and dates the German way on a de-DE computer", async () => {
    const { formatNumber, formatDate, formatTaxRate } = await formatsOn("de-DE");

    expect(formatNumber(1234.56, { minimumFractionDigits: 2 })).toBe("1.234,56");
    expect(formatDate(NOV_25)).toBe("25.11.2026");
    expect(formatTaxRate(13.5)).toBe("13,5\u00a0%");
  });

  it("formats numbers and dates the US way on an en-US computer", async () => {
    const { formatNumber, formatDate } = await formatsOn("en-US");

    expect(formatNumber(1234.56, { minimumFractionDigits: 2 })).toBe("1,234.56");
    expect(formatDate(NOV_25)).toBe("11/25/2026");
  });

  it("reads macOS's region override, as in English with the region set to Germany", async () => {
    const { formatLocale, formatNumber } = await formatsOn("en-US@rg=dezzzz");

    expect(formatLocale()).toBe("en-DE");
    expect(formatNumber(1234.56, { minimumFractionDigits: 2 })).toBe("1.234,56");
  });

  it("falls back to the browser's locale outside the desktop app or for a tag it cannot read", async () => {
    expect((await formatsOn(undefined)).formatLocale()).toBe(navigator.language);
    expect((await formatsOn("not a locale")).formatLocale()).toBe(navigator.language);
  });
});

describe("the format override in Settings", () => {
  it("formats in Greek with English as the interface language, keeps it across a restart and can follow the computer again", async () => {
    const formats = await formatsOn("en-US");
    const changed = vi.fn();
    formats.subscribeFormats(changed);

    formats.setFormatOverride("el-GR");
    expect(changed).toHaveBeenCalled();
    expect(formats.formatNumber(1234.56, { minimumFractionDigits: 2 })).toBe("1.234,56");
    expect(formats.formatDate(NOV_25)).toBe("25/11/2026");

    const restarted = await formatsOn("en-US");
    expect(restarted.getFormatOverride()).toBe("el-GR");
    expect(restarted.formatDate(NOV_25)).toBe("25/11/2026");

    restarted.setFormatOverride(null);
    expect(restarted.formatDate(NOV_25)).toBe("11/25/2026");
    expect((await formatsOn("en-US")).getFormatOverride()).toBeNull();
  });
});

describe("the first day of the week", () => {
  it("is the locale's: Monday for de-DE and el-GR, Sunday for en-US", async () => {
    expect((await formatsOn("de-DE")).weekStartsOn()).toBe(1);
    expect((await formatsOn("el-GR")).weekStartsOn()).toBe(1);
    const us = await formatsOn("en-US");
    expect(us.weekStartsOn()).toBe(0);

    us.setFormatOverride("de-DE");
    expect(us.weekStartsOn()).toBe(1);
  });

  it("starts the week holding a day on that first day, at local midnight", async () => {
    const de = await formatsOn("de-DE");
    // 25 November 2026 is a Wednesday: its week starts on Monday the 23rd, ends on Sunday the 29th.
    expect(de.toDateValue(de.startOfLocalWeek(NOV_25))).toBe("2026-11-23");
    expect(de.toDateValue(de.addLocalDays(de.startOfLocalWeek(NOV_25), 6))).toBe("2026-11-29");
    expect(de.startOfLocalWeek(NOV_25).getHours()).toBe(0);
    const us = await formatsOn("en-US");
    expect(us.toDateValue(us.startOfLocalWeek(NOV_25))).toBe("2026-11-22");
  });
});

describe("durations", () => {
  it("read in the interface language, whole hours as hours and the rest in minutes", async () => {
    const { formatDuration } = await formatsOn("en-US");
    const { setLanguage } = await import("@/lib/i18n");

    setLanguage("en");
    expect(formatDuration(45)).toBe("45 minutes");
    expect(formatDuration(90)).toBe("90 minutes");
    expect(formatDuration(120)).toBe("2 hours");
    expect(formatDuration(0)).toBe("0 minutes");
    setLanguage("de");
    expect(formatDuration(60)).toBe("1 Stunde");
    setLanguage("en");
  });
});

describe("file sizes", () => {
  it("read in kilobytes, then in megabytes, in the interface language", async () => {
    const { formatFileSize } = await formatsOn("en-US");
    const { setLanguage } = await import("@/lib/i18n");

    setLanguage("en");
    expect([3, 312_000, 1024 ** 2 - 1, 10 * 1024 ** 2, 4_400_000].map(formatFileSize)).toEqual(["1 kB", "305 kB", "1 MB", "10 MB", "4.2 MB"]);
    setLanguage("fr");
    expect(formatFileSize(4_400_000)).toMatch(/^4,2\sMo$/);
    setLanguage("en");
  });
});

describe("country names", () => {
  it("come from the platform in the interface language, whatever the format locale", async () => {
    const { countryName } = await formatsOn("en-US");
    const { setLanguage } = await import("@/lib/i18n");

    setLanguage("de");
    expect(countryName("GR")).toBe("Griechenland");
    setLanguage("fr");
    expect(countryName("DE")).toBe("Allemagne");
    setLanguage("en");
    expect(countryName("DE")).toBe("Germany");
  });
});

describe("amounts", () => {
  it("use the format locale with the business currency", async () => {
    await formatsOn("de-DE");
    const { formatMoney } = await import("@/lib/formats");

    expect(formatMoney(1234.5, "EUR")).toBe("1.234,50\u00a0€");
    expect(formatMoney(1234.5, "USD")).toBe("1.234,50\u00a0$");
  });
});

describe("relative times", () => {
  it("name the largest whole unit in the format locale", async () => {
    const now = NOV_25.getTime();
    const threeDaysAgo = now - 3 * 86_400_000 - 3_600_000;
    expect((await formatsOn("en-US")).formatTimeAgo(threeDaysAgo, now)).toBe("3 days ago");
    expect((await formatsOn("de-DE")).formatTimeAgo(threeDaysAgo, now)).toBe("vor 3 Tagen");
    expect((await formatsOn("en-US")).formatTimeAgo(now - 20_000, now)).toBe("20 seconds ago");
    expect((await formatsOn("en-US")).formatTimeAgo(now - 400, now)).toBe("now");
  });
});

describe("the locales Settings offers", () => {
  it("cover every country preset's locale and US English", async () => {
    const { FORMAT_LOCALES } = await formatsOn("en-US");
    const presetLocales = Object.values(presets)
      .map((preset) => preset.locale.locale)
      .filter((locale) => locale.includes("-"));

    expect([...FORMAT_LOCALES].sort()).toEqual([...presetLocales, "en-US"].sort());
  });
});

describe("discreet mode", () => {
  it("hides every amount in its currency's place, and leaves plain numbers, percentages and dates", async () => {
    const formats = await formatsOn("en-US");
    const { formatMoney } = await import("@/lib/formats");
    const changed = vi.fn();
    formats.subscribeFormats(changed);
    expect(formatMoney(1234.5, "EUR")).toBe("€1,234.50");

    formats.setDiscreet(true);

    expect(changed).toHaveBeenCalled();
    expect(document.documentElement).toHaveAttribute("data-discreet");
    expect(formatMoney(1234.5, "EUR")).toBe(`${formats.HIDDEN_MARK}€•••••`);
    expect(formatMoney(7, "EUR")).toBe(formatMoney(1234567.89, "EUR"));
    expect(formatMoney(1234.5, null)).toBe(`${formats.HIDDEN_MARK}•••••`);
    expect(formats.numberFormat({ style: "currency", currency: "USD" }).format(99)).toBe(`${formats.HIDDEN_MARK}$•••••`);
    expect(formats.formatNumber(1234.56, { minimumFractionDigits: 2 })).toBe("1,234.56");
    expect(formats.formatNumber(0.24, { style: "percent" })).toBe("24%");
    expect(formats.formatDate(NOV_25)).toBe("11/25/2026");

    formats.setDiscreet(false);
    expect(document.documentElement).not.toHaveAttribute("data-discreet");
    expect(formatMoney(1234.5, "EUR")).toBe("€1,234.50");
  });

  it("puts the dots where the locale puts the figure, and stays on across a restart", async () => {
    const formats = await formatsOn("de-DE");
    formats.setDiscreet(true);

    const restarted = await formatsOn("de-DE");
    const { formatMoney } = await import("@/lib/formats");
    expect(restarted.isDiscreet()).toBe(true);
    expect(formatMoney(1234.5, "EUR")).toBe(`${restarted.HIDDEN_MARK}•••••\u00a0€`);
    restarted.setDiscreet(false);
  });
});

describe("numberOrUndefined", () => {
  it("reads a typed number and leaves blank or junk undefined", async () => {
    const { numberOrUndefined } = await formatsOn("en-US");
    expect(numberOrUndefined("12.5")).toBe(12.5);
    expect(numberOrUndefined("0")).toBe(0);
    expect(numberOrUndefined("  ")).toBeUndefined();
    expect(numberOrUndefined("abc")).toBeUndefined();
  });
});

describe("afterBusinessToday", () => {
  afterEach(() => vi.useRealTimers());

  it("disables the days after today in the business time zone, not the computer's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 02:30 on 1 April in Athens, still 31 March in New York.
    vi.setSystemTime(new Date("2026-03-31T23:30:00Z"));
    const { afterBusinessToday } = await formatsOn("en-US");

    const athens = afterBusinessToday("Europe/Athens");
    expect(athens(new Date(2026, 2, 31))).toBe(false);
    expect(athens(new Date(2026, 3, 1))).toBe(false);
    expect(athens(new Date(2026, 3, 2))).toBe(true);
    expect(afterBusinessToday("America/New_York")(new Date(2026, 3, 1))).toBe(true);
  });
});

describe("businessNow", () => {
  it("reads the business's wall clock, whatever the computer's zone", async () => {
    const { businessNow } = await formatsOn("en-GB");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T23:30:00Z"));
    try {
      // Half past one the next morning in Athens (UTC+2), half past six the evening before in New York.
      const athens = businessNow("Europe/Athens");
      expect([athens.getDate(), athens.getHours(), athens.getMinutes()]).toEqual([13, 1, 30]);
      const newYork = businessNow("America/New_York");
      expect([newYork.getDate(), newYork.getHours(), newYork.getMinutes()]).toEqual([12, 18, 30]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a stored moment in a date-time field", () => {
  it("reads one with seconds, a day alone as its midnight, and none as empty", async () => {
    const { dateTimeValueOf } = await formatsOn("en-GB");
    expect(["2026-12-24T18:30:00", "2026-12-24", "", null].map(dateTimeValueOf)).toEqual(["2026-12-24T18:30", "2026-12-24T00:00", "", ""]);
  });
});
