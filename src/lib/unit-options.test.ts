import { afterEach, describe, expect, it } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { formatUnitLabel, normalizeCatalogUnitValue } from "@/lib/unit-options";

afterEach(() => setLanguage("en"));

describe("catalog units", () => {
  it("show in the interface language, so switching language changes the unit names", () => {
    const shown = () => ["pcs", "service", "night", "hour"].map((unit) => formatUnitLabel(unit));

    setLanguage("en");
    expect(shown()).toEqual(["Pieces", "Services", "Nights", "Hours"]);
    setLanguage("el");
    expect(shown()).toEqual(["Τεμάχια", "Υπηρεσίες", "Διανυκτερεύσεις", "Ώρες"]);
  });

  it("read the Greek labels older items stored as the same unit codes", () => {
    expect(["τεμ.", "υπηρ.", "διανυκτ.", "ώρα"].map((label) => normalizeCatalogUnitValue(label))).toEqual([
      "pcs",
      "service",
      "night",
      "hour",
    ]);
    setLanguage("en");
    expect(formatUnitLabel("υπηρ.")).toBe("Services");
  });

  it("keep a unit the owner typed that is not on the list", () => {
    expect(formatUnitLabel("crate")).toBe("crate");
    expect(normalizeCatalogUnitValue("crate")).toBe("crate");
  });
});
