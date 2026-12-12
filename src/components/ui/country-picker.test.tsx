import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CountryPicker } from "@/components/ui/country-picker";
import { setLanguage, t } from "@/lib/i18n";

const noop = () => {};

describe("CountryPicker", () => {
  it("reads a country typed by its name and shows it in the interface language", () => {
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

  it("uses Greek labels while keeping English names searchable", async () => {
    setLanguage("el");
    const user = userEvent.setup();

    render(<CountryPicker value="" clearable onChange={noop} />);

    await user.click(screen.getByRole("combobox"));

    const noCountry = t("No country found", undefined, "el");
    const searchInput = screen.getByPlaceholderText(t("Search country", undefined, "el"));
    await user.type(searchInput, "Atlantis");
    expect(screen.getByText(noCountry)).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, "Greece");

    expect(screen.queryByText(noCountry)).not.toBeInTheDocument();
    expect(screen.getByText("Ελλάδα")).toBeInTheDocument();
  });

  it("names countries through the platform in any interface language, searchable by that name", async () => {
    setLanguage("de");
    const user = userEvent.setup();

    render(<CountryPicker value="GRC" onChange={noop} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("Griechenland");

    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByPlaceholderText(t("Search country", undefined, "de")), "Deutschland");
    expect(screen.getByText("Deutschland")).toBeInTheDocument();
  });
});
