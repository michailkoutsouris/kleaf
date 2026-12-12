import { describe, expect, it } from "vitest";

import { parseSerials } from "./tracking-entry";

describe("tracked-unit entry", () => {
  it("reads serials split by lines, commas or semicolons", () => {
    expect(parseSerials("SN1, SN2;SN3\n\n SN4 ")).toEqual(["SN1", "SN2", "SN3", "SN4"]);
  });
});
