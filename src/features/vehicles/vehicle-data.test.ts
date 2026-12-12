import { describe, expect, it } from "vitest";

import { MODEL_YEAR } from "@/shared/field-limits";

import { vehicleYearOptions } from "./vehicle-data";

describe("the vehicle Year picker", () => {
  it("offers the years the service accepts, newest first, down to the oldest offered", () => {
    const years = vehicleYearOptions();
    expect(years[0]).toBe(String(MODEL_YEAR.max));
    expect(years.at(-1)).toBe(String(MODEL_YEAR.offeredFrom));
  });

  it("keeps a stored year outside that range, so the record can be saved as it is", () => {
    expect(vehicleYearOptions("1965")).toContain("1965");
    expect(vehicleYearOptions("1965").at(-1)).toBe("1965");
    expect(vehicleYearOptions("2020").filter((year) => year === "2020")).toHaveLength(1);
  });
});
