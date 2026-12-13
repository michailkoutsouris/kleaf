import { describe, expect, it } from "vitest";

import { ibanField, isValidIban } from "./iban";

describe("IBAN", () => {
  it("checks the mod-97 checksum, spaces and case aside", () => {
    expect(isValidIban("GR16 0110 1250 0000 0001 2300 695")).toBe(true);
    expect(isValidIban("gr1601101250000000012300695")).toBe(true);
    expect(isValidIban("GR17 0110 1250 0000 0001 2300 695")).toBe(false);
    expect(isValidIban("not an iban")).toBe(false);
  });

  it("is stored without spaces in capitals, and empty means no account", () => {
    expect(ibanField.parse(" gr16 0110 1250 0000 0001 2300 695 ")).toBe("GR1601101250000000012300695");
    expect(ibanField.parse("")).toBe("");
    expect(ibanField.safeParse("GR17 0110 1250 0000 0001 2300 695").success).toBe(false);
  });
});
