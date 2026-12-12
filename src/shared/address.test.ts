import { describe, expect, it } from "vitest";

import { formatAddress } from "./address";

describe("formatAddress", () => {
  it("writes street, postal code with city, then region and country, leaving out what is not known", () => {
    expect(formatAddress({ address: "Ermou 12", postalCode: "10563", city: "Athens", region: "Attica", country: "GR" })).toBe(
      "Ermou 12, 10563 Athens, Attica, GR",
    );
    expect(formatAddress({ address: " ", city: "Athens" })).toBe("Athens");
    expect(formatAddress({})).toBe("");
  });
});
