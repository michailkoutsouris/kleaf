import { describe, expect, it } from "vitest";

import { MODEL_YEAR } from "@/shared/field-limits";

import { vehicleYearOptions } from "./vehicle-data";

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
