import { afterEach, describe, expect, it } from "vitest";

import { businessCountryAlpha2, businessCountryAlpha3, setBusinessCountry } from "@/lib/business-countries";

describe("the business country", () => {
  afterEach(() => setBusinessCountry(null));

  it("is the country preset's key, as alpha-2 and alpha-3", () => {
    setBusinessCountry("DE");
    expect([businessCountryAlpha2(), businessCountryAlpha3()]).toEqual(["DE", "DEU"]);
  });

  // New records then start with no country, and phones parse with no national default.
  it("is none for a preset that is no country, and before the settings load", () => {
    expect([businessCountryAlpha2(), businessCountryAlpha3()]).toEqual([undefined, ""]);
    setBusinessCountry("OTHER");
    expect([businessCountryAlpha2(), businessCountryAlpha3()]).toEqual([undefined, ""]);
  });
});
