import { afterEach, describe, expect, it } from "vitest";

import { setLanguage, t } from "@/lib/i18n";
import { MODEL_YEAR } from "@/shared/field-limits";

import { vehicleColorLabel, vehicleYearOptions } from "./vehicle-data";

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

  it("translates a listed colour, whatever its case, and keeps a typed one as typed", () => {
    setLanguage("el");
    expect(vehicleColorLabel("black")).toBe(t("Black"));
    expect(vehicleColorLabel("Black")).not.toBe("Black");
    expect(vehicleColorLabel("Midnight Purple")).toBe("Midnight Purple");
    expect(vehicleColorLabel(null)).toBe("");
  });
});
