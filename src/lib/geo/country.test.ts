import { describe, expect, it } from "vitest";

import { setLanguage } from "@/lib/i18n";

import {
  formatCountryDisplayName,
  getCountrySearchAliases,
  normalizeCountryToAlpha3,
  resolveCountryInput,
} from "@/lib/geo/country";

describe("resolveCountryInput", () => {
  it("normalizes alpha-2 input", () => {
    const result = resolveCountryInput("BR");

    expect(result).toMatchObject({
      status: "resolved",
      alpha2: "BR",
      alpha3: "BRA",
      numeric: "076",
      name: "Brazil",
      matchType: "alpha2",
    });
  });

  it("normalizes alpha-3 input", () => {
    const result = resolveCountryInput("BRA");

    expect(result).toMatchObject({
      status: "resolved",
      alpha2: "BR",
      alpha3: "BRA",
      numeric: "076",
      name: "Brazil",
      matchType: "alpha3",
    });
  });

  it("normalizes numeric ISO input", () => {
    const result = resolveCountryInput("76");

    expect(result).toMatchObject({
      status: "resolved",
      alpha2: "BR",
      alpha3: "BRA",
      numeric: "076",
      name: "Brazil",
      matchType: "numeric",
    });
  });

  it("normalizes lowercase freeform input", () => {
    const result = resolveCountryInput("  brazil  ");

    expect(result).toMatchObject({
      status: "resolved",
      alpha2: "BR",
      alpha3: "BRA",
      numeric: "076",
      name: "Brazil",
      matchType: "name",
    });
  });

  it("normalizes Greek freeform input", () => {
    const result = resolveCountryInput("Ελλάδα");

    expect(result).toMatchObject({
      status: "resolved",
      alpha2: "GR",
      alpha3: "GRC",
      numeric: "300",
      name: "Greece",
      matchType: "name",
    });
  });

  it("returns unresolved for an unknown country", () => {
    const result = resolveCountryInput("Atlantis");

    expect(result).toEqual({
      status: "unresolved",
      rawInput: "Atlantis",
      normalizedQuery: "atlantis",
    });
  });

  it("normalizes country values to alpha-3", () => {
    expect(normalizeCountryToAlpha3("Ελλάδα")).toBe("GRC");
    expect(normalizeCountryToAlpha3("GR")).toBe("GRC");
    expect(normalizeCountryToAlpha3("GRC")).toBe("GRC");
    expect(normalizeCountryToAlpha3("Atlantis")).toBeUndefined();
  });

  it("names countries in the interface language", () => {
    setLanguage("en");
    expect(formatCountryDisplayName("GRC")).toBe("Greece");
    expect(formatCountryDisplayName("Ελλάδα")).toBe("Greece");
    setLanguage("el");
    expect(formatCountryDisplayName("GRC")).toBe("Ελλάδα");
    setLanguage("es");
    expect(formatCountryDisplayName("DEU")).toBe("Alemania");
    setLanguage("en");
  });

  it("returns search aliases for both locales and ISO codes", () => {
    const aliases = getCountrySearchAliases("GR");

    expect(aliases).toContain("GR");
    expect(aliases).toContain("GRC");
    expect(aliases).toContain("300");
    expect(aliases).toContain("Greece");
    expect(aliases).toContain("Ελλάδα");
  });
});
