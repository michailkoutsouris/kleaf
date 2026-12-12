import { describe, expect, it } from "vitest";

import { vehicleHeadline } from "./vehicle-label";

describe("vehicleHeadline", () => {
  it("names a vehicle by year, make and model, skipping what is missing", () => {
    expect(vehicleHeadline({ year: 2020, make: "Toyota", model: " Corolla " })).toBe("2020 Toyota Corolla");
    expect(vehicleHeadline({ make: "Fiat", model: "500", year: null })).toBe("Fiat 500");
  });

  it("is empty when nothing is recorded, so each surface words its own fallback", () => {
    expect(vehicleHeadline({ make: " ", model: null })).toBe("");
    expect(vehicleHeadline(null)).toBe("");
  });
});
