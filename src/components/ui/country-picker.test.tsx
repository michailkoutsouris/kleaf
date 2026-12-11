import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CountryPicker } from "@/components/ui/country-picker";

const i18nState = vi.hoisted(() => ({
  language: "en" as "en" | "el" | "de",
}));

const translations = {
  en: {
    "Select a country": "Select a country",
    "Search country": "Search country",
    "No country found": "No country found",
    None: "None",
  },
  el: {
    "Select a country": "Επιλέξτε χώρα",
    "Search country": "Αναζήτηση χώρας",
    "No country found": "Δεν βρέθηκε χώρα",
    None: "Καμία",
  },
} as const;

vi.mock("@/lib/i18n", () => ({
  getLanguage: () => i18nState.language,
  useLanguage: () => i18nState.language,
  t: (key: keyof (typeof translations)["en"]) =>
    (translations as Record<string, Record<string, string>>)[i18nState.language]?.[key] || key,
}));

const noop = () => {};

describe("CountryPicker", () => {
  beforeEach(() => {
    i18nState.language = "en";
  });

  it("reads legacy values as their country and shows the localized label", () => {
    render(<CountryPicker value="Ελλάδα" onChange={noop} />);

    expect(screen.getByRole("combobox")).toHaveTextContent("Greece");
  });

  it("gives the alpha-3 code on selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<CountryPicker value="" onChange={onChange} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("Germany"));

    expect(onChange).toHaveBeenCalledWith("DEU");
  });

  it("clears an optional country to an empty value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<CountryPicker value="GRC" clearable onChange={onChange} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("None"));

    expect(onChange).toHaveBeenCalledWith("");
  });

  it("uses Greek labels while keeping English aliases searchable", async () => {
    i18nState.language = "el";
    const user = userEvent.setup();

    render(<CountryPicker value="" clearable onChange={noop} />);

    await user.click(screen.getByRole("combobox"));

    const searchInput = screen.getByPlaceholderText("Αναζήτηση χώρας");
    await user.type(searchInput, "Atlantis");
    expect(screen.getByText("Δεν βρέθηκε χώρα")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Greece");

    expect(screen.queryByText("Δεν βρέθηκε χώρα")).not.toBeInTheDocument();
    expect(screen.getByText("Ελλάδα")).toBeInTheDocument();
  });

  it("names countries through the platform in any interface language, searchable by that name", async () => {
    i18nState.language = "de";
    const user = userEvent.setup();

    render(<CountryPicker value="GRC" onChange={noop} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("Griechenland");

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText("Search country"), "Deutschland");
    expect(screen.getByText("Deutschland")).toBeInTheDocument();
  });
});
