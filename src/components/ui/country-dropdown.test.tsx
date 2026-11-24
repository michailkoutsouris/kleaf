import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CountryDropdown } from "@/components/ui/country-dropdown";

const i18nState = vi.hoisted(() => ({
  language: "en" as "en" | "el",
}));

const translations = {
  en: {
    "Select a country": "Select a country",
    "Search country": "Search country",
    "No country found": "No country found",
    "Clear country": "Clear country",
  },
  el: {
    "Select a country": "Επιλέξτε χώρα",
    "Search country": "Αναζήτηση χώρας",
    "No country found": "Δεν βρέθηκε χώρα",
    "Clear country": "Καθαρισμός χώρας",
  },
} as const;

vi.mock("@/lib/i18n", () => ({
  getLanguage: () => i18nState.language,
  t: (key: keyof (typeof translations)["en"]) =>
    translations[i18nState.language][key] || key,
}));

vi.mock("react-circle-flags", () => ({
  CircleFlag: ({ countryCode }: { countryCode: string }) => (
    <div data-testid={`flag-${countryCode}`} />
  ),
}));

describe("CountryDropdown", () => {
  beforeEach(() => {
    i18nState.language = "en";
  });

  it("preselects legacy values and shows the localized label", () => {
    render(<CountryDropdown defaultValue="Ελλάδα" />);

    expect(screen.getByRole("combobox")).toHaveTextContent("Greece");
  });

  it("emits alpha-3 country objects on selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<CountryDropdown onChange={onChange} />);

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("Germany"));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        alpha2: "DE",
        alpha3: "DEU",
      }),
    );
  });

  it("supports clearing optional selections", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <CountryDropdown
        defaultValue="GRC"
        allowClear
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByText("Clear country"));

    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByRole("combobox")).toHaveTextContent("Select a country");
  });

  it("uses Greek labels while keeping English aliases searchable", async () => {
    i18nState.language = "el";
    const user = userEvent.setup();

    render(<CountryDropdown allowClear />);

    await user.click(screen.getByRole("combobox"));

    const searchInput = screen.getByPlaceholderText("Αναζήτηση χώρας");
    await user.type(searchInput, "Atlantis");
    expect(screen.getByText("Δεν βρέθηκε χώρα")).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Greece");

    expect(screen.queryByText("Δεν βρέθηκε χώρα")).not.toBeInTheDocument();
    expect(screen.getByText("Ελλάδα")).toBeInTheDocument();
  });
});
