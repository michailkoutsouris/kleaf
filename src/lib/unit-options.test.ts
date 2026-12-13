import { describe, expect, it } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";
import { formatQuantity, formatSignedQuantity, formatUnitLabel, normalizeCatalogUnitValue } from "@/lib/unit-options";

describe("catalog units", () => {
  it("show in the interface language, so switching language changes the unit names", () => {
    const shown = () => ["pcs", "service", "night", "hour"].map((unit) => formatUnitLabel(unit));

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
    expect(formatUnitLabel("υπηρ.")).toBe("Services");
  });

  it("keep a unit the owner typed that is not on the list", () => {
    expect(formatUnitLabel("crate")).toBe("crate");
    expect(normalizeCatalogUnitValue("crate")).toBe("crate");
  });

  it("format quantities and signed variances in the active format locale", () => {
    setFormatOverride("de-DE");
    try {
      expect(formatQuantity(2.5, "kg")).toBe("2,5 Kilograms");
      expect(formatSignedQuantity(2.5, "kg")).toBe("+2,5 Kilograms");
      expect(formatSignedQuantity(-1.5, "kg")).toBe("-1,5 Kilograms");
      expect(formatSignedQuantity(0, "kg")).toBe("0 Kilograms");
    } finally {
      setFormatOverride(null);
    }
  });
});
