import { describe, expect, it } from "vitest";

import { businessOf } from "@/context/BusinessContext";

describe("the business", () => {
  it("names its country as the preset's key, alpha-2 and alpha-3", () => {
    const { country, countryAlpha2, countryAlpha3 } = businessOf({ country: "DE" });
    expect([country, countryAlpha2, countryAlpha3]).toEqual(["DE", "DE", "DEU"]);
  });

  // New records then start with no country, and phones parse with no national default.
  it("has no country for a preset that is no country, and before the settings load", () => {
    expect([businessOf().countryAlpha2, businessOf().countryAlpha3]).toEqual([undefined, ""]);
    expect([businessOf({ country: "OTHER" }).countryAlpha2, businessOf({ country: "OTHER" }).countryAlpha3]).toEqual([undefined, ""]);
  });

  it("takes the computer's time zone until the settings name one", () => {
    expect(businessOf().timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(businessOf({ timeZone: "Pacific/Auckland" }).timeZone).toBe("Pacific/Auckland");
  });
});
