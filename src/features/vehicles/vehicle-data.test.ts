import { afterEach, describe, expect, it } from "vitest";

import { setLanguage, t } from "@/lib/i18n";
import { MODEL_YEAR } from "@/shared/field-limits";

import { OTHER_MAKE, vehicleHeadline } from "@/shared/vehicle-label";

import { vehicleColorHex, vehicleColorLabel, vehicleMakeLabel, vehicleYearOptions } from "./vehicle-data";

describe("the vehicle Year picker", () => {
  it("offers the years the service accepts, newest first", () => {
    const years = vehicleYearOptions();
    expect(years[0]).toBe(String(MODEL_YEAR.max));
    expect(years.at(-1)).toBe(String(MODEL_YEAR.min));
  });

  it("keeps a stored year outside that range, so the record can be saved as it is", () => {
    const later = String(MODEL_YEAR.max + 1);
    expect(vehicleYearOptions(later)[0]).toBe(later);
    expect(vehicleYearOptions("2020").filter((year) => year === "2020")).toHaveLength(1);
  });
});

describe("vehicleColorLabel", () => {
  afterEach(() => setLanguage("en"));

  it("words a listed colour's code in the interface language, and keeps a typed one as typed", () => {
    setLanguage("el");
    expect(vehicleColorLabel("pearl_white")).toBe(t("Pearl white"));
    expect(vehicleColorLabel("pearl_white")).not.toBe("Pearl white");
    expect(vehicleColorHex("pearl_white")).toBe("#f5f5f4");
    expect(vehicleColorLabel("Midnight Purple")).toBe("Midnight Purple");
    expect(vehicleColorHex("Midnight Purple")).toBeUndefined();
    expect(vehicleColorLabel(null)).toBe("");
  });
});

describe("the other-make code", () => {
  afterEach(() => setLanguage("en"));

  it("is worded where a make shows, a listed make stays a name, and a headline leaves it out", () => {
    setLanguage("el");
    expect(vehicleMakeLabel(OTHER_MAKE)).toBe(t("Other"));
    expect(vehicleMakeLabel("Toyota")).toBe("Toyota");
    expect(vehicleHeadline({ make: OTHER_MAKE, model: "Roadster", year: 1962 })).toBe("1962 Roadster");
  });
});
