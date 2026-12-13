import { describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";
import { taxIdLabel, taxIdWarning } from "@/lib/tax-id-warning";

import presetFile from "../../data/country-presets.json";

// Fabricated Greek ΑΦΜ numbers: 123456783 passes the checksum, 123456784 does not.
describe("tax-ID warning", () => {
  it("names the preset's tax-ID label for a Greek ΑΦΜ that fails the checksum", () => {
    setLanguage("el");
    expect(taxIdWarning("GRC", "123456784")).toContain("ΑΦΜ");
    setLanguage("en");
    expect(taxIdWarning("GRC", "123456784")).toContain("Tax ID (AFM)");
  });

  it("stays silent for a Greek ΑΦΜ that passes, with or without the EL prefix, and for an empty field", () => {
    expect(taxIdWarning("GRC", "123456783")).toBeNull();
    expect(taxIdWarning("GRC", "EL 448 756 087")).toBeNull();
    expect(taxIdWarning("GRC", "  ")).toBeNull();
  });

  it("falls back to the English label, then the preset's own, like every preset wording", () => {
    setLanguage("fr");
    expect(taxIdWarning("DEU", "DE123")).toContain("VAT ID (USt-IdNr.)");
    setLanguage("de");
    expect(taxIdLabel("GRC")).toBe("Tax ID (AFM)");
    setLanguage("en");
  });

  it("labels the tax-ID field as the country's preset does, and plain Tax ID without one", () => {
    expect(taxIdLabel("GR")).toBe("Tax ID (AFM)");
    expect(taxIdLabel("DEU")).toBe("VAT ID (USt-IdNr.)");
    expect(taxIdLabel("OTHER")).toBe("Tax ID");
    expect(taxIdLabel(undefined)).toBe("Tax ID");
  });

  it("accepts any tax ID with no warning for a country without a preset, Other, or no country", () => {
    for (const country of ["USA", "CHE", "OTHER", "", null, undefined]) {
      expect(taxIdWarning(country, "anything at all")).toBeNull();
    }
  });

  it("reads its rule only from the preset data: adding a country is a data change", async () => {
    const withSwitzerland = structuredClone(presetFile);
    (withSwitzerland.presets as Record<string, unknown>).CH = {
      ...presetFile.presets.DE,
      taxId: { ...presetFile.presets.DE.taxId, label: { de: "MWST-Nummer" }, prefix: "CHE", format: "^\\d{9}$" },
    };
    vi.resetModules();
    vi.doMock("../../data/country-presets.json", () => ({ default: withSwitzerland }));
    try {
      const { taxIdWarning: check } = await import("@/lib/tax-id-warning");
      expect(check("CHE", "CHE-123.456.789")).toBeNull();
      expect(check("CHE", "CHE-123.456.78")).toContain("MWST-Nummer");
    } finally {
      vi.doUnmock("../../data/country-presets.json");
    }
  });
});
