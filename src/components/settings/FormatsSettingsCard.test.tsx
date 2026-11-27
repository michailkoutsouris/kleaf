import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { FormatsSettingsCard } from "@/components/settings/FormatsSettingsCard";
import { getFormatOverride, setFormatOverride } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";

// jsdom lacks the pointer-capture methods Radix Select calls.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
});

afterEach(() => {
  setFormatOverride(null);
  setLanguage("en");
});

describe("Formats setting", () => {
  it("follows the computer until a locale is chosen, independently of the interface language", async () => {
    const user = userEvent.setup();
    setLanguage("en");
    render(<FormatsSettingsCard />);

    const select = screen.getByRole("combobox", { name: "Regional format" });
    expect(select).toHaveTextContent("Follow the computer");
    // jsdom's computer is en-US.
    expect(screen.getByText("11/25/2026 · 1,234.56")).toBeInTheDocument();

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Greek (Greece)" }));

    expect(getFormatOverride()).toBe("el-GR");
    expect(select).toHaveTextContent("Greek (Greece)");
    expect(screen.getByText("25/11/2026 · 1.234,56")).toBeInTheDocument();

    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Follow the computer" }));
    expect(getFormatOverride()).toBeNull();
    expect(screen.getByText("11/25/2026 · 1,234.56")).toBeInTheDocument();
  });

  it("names the locales in the interface language", async () => {
    const user = userEvent.setup();
    setLanguage("de");
    render(<FormatsSettingsCard />);

    await user.click(screen.getByRole("combobox"));
    expect(screen.getByRole("option", { name: "Griechisch (Griechenland)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Deutsch (Österreich)" })).toBeInTheDocument();
  });
});
