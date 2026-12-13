import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AddressFacts, avatarFallback, initialsOf } from "@/components/ui/record";
import { BuildingsIcon } from "@/components/ui/phosphor-icons";
import { setLanguage } from "@/lib/i18n";

describe("AddressFacts", () => {
  it("shows the address on one line and the country by its name", () => {
    render(<AddressFacts address="42 Ermou Street" city="Athens" postalCode="10563" country="GRC" />);

    expect(screen.getByText("Greece")).toBeInTheDocument();
    expect(screen.getByText("42 Ermou Street, 10563 Athens")).toBeInTheDocument();
  });

  it("names the country in the interface language and follows a language switch", () => {
    setLanguage("de");
    const { rerender } = render(<AddressFacts address="42 Ermou Street" country="GRC" />);
    expect(screen.getByText("Griechenland")).toBeInTheDocument();

    setLanguage("it");
    rerender(<AddressFacts address="42 Ermou Street" country="GRC" />);
    expect(screen.getByText("Grecia")).toBeInTheDocument();
  });

  it("shows a country it does not know as typed", () => {
    render(<AddressFacts address="1 Harbour Lane" country="Atlantis" />);

    expect(screen.getByText("Atlantis")).toBeInTheDocument();
    expect(screen.getByText("1 Harbour Lane")).toBeInTheDocument();
  });

  it("says nothing is recorded when there is no address or country", () => {
    render(<AddressFacts />);

    expect(screen.getAllByText("Not recorded")).toHaveLength(2);
  });
});

describe("a record's picture fallback", () => {
  it("takes a person's initials and a typed record's icon", () => {
    expect(initialsOf("  maria  papadopoulou kosta ")).toBe("MP");
    expect(initialsOf(null)).toBe("");
    expect(avatarFallback("Maria Papadopoulou")).toBe("MP");
    const { container } = render(<>{avatarFallback("Acme Ltd", BuildingsIcon)}</>);
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
