import { describe, expect, it } from "vitest";

import {
  COUNTRY_CODES,
  formatCountryDisplayName,
  getCountrySearchAliases,
  normalizeCountryToAlpha3,
  resolveCountryInput,
} from "./country";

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

  it("reads a country typed in any shipped language", () => {
    expect(normalizeCountryToAlpha3("Deutschland")).toBe("DEU");
    expect(normalizeCountryToAlpha3("Allemagne")).toBe("DEU");
    expect(normalizeCountryToAlpha3("Alemania")).toBe("DEU");
    expect(normalizeCountryToAlpha3("Germania")).toBe("DEU");
    expect(normalizeCountryToAlpha3("Grecia")).toBe("GRC");
    expect(normalizeCountryToAlpha3("Griechenland")).toBe("GRC");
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

  it("names countries in the language asked for", () => {
    expect(formatCountryDisplayName("GRC", "en")).toBe("Greece");
    expect(formatCountryDisplayName("Ελλάδα", "en")).toBe("Greece");
    expect(formatCountryDisplayName("GRC", "el")).toBe("Ελλάδα");
    expect(formatCountryDisplayName("DEU", "es")).toBe("Alemania");
  });

  it("returns search aliases for every shipped language and the ISO codes", () => {
    const aliases = getCountrySearchAliases("GR");

    expect(aliases).toContain("GR");
    expect(aliases).toContain("GRC");
    expect(aliases).toContain("300");
    expect(aliases).toContain("Greece");
    expect(aliases).toContain("Ελλάδα");
    expect(aliases).toContain("Griechenland");
  });
});

describe("COUNTRY_CODES", () => {
  // Regression: the picker listed a second dataset's codes (XKX, EUE, ...) that read back as no country.
  it("offers only countries that read back as themselves", () => {
    expect(COUNTRY_CODES.length).toBeGreaterThan(240);
    expect(COUNTRY_CODES.filter(({ alpha3 }) => normalizeCountryToAlpha3(alpha3) !== alpha3)).toEqual([]);
  });
});
