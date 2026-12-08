import { describe, expect, it } from "vitest";

import { parseLots, parseSerials } from "@/lib/tracking-entry";

describe("tracked-unit entry", () => {
  it("reads serials split by lines, commas or semicolons", () => {
    expect(parseSerials("SN1, SN2;SN3\n\n SN4 ")).toEqual(["SN1", "SN2", "SN3", "SN4"]);
  });

  it("reads a lot per line with its quantity, a decimal comma included", () => {
    expect(parseLots("LOT-A x 5\nLOT-B × 1,5; LOT-C 2\nLOT-D", 3)).toEqual([
      { lotNumber: "LOT-A", quantity: 5 },
      { lotNumber: "LOT-B", quantity: 1.5 },
      { lotNumber: "LOT-C", quantity: 2 },
      { lotNumber: "LOT-D", quantity: 3 },
    ]);
  });

  // The receipt's one-line field asks for "number x qty, comma-separated".
  it("splits lots on a comma that is not a decimal comma", () => {
    expect(parseLots("LOT-A x 5, LOT-B x 3", 8)).toEqual([
      { lotNumber: "LOT-A", quantity: 5 },
      { lotNumber: "LOT-B", quantity: 3 },
    ]);
    expect(parseLots("LOT-A,LOT-B 1,5", 2)).toEqual([
      { lotNumber: "LOT-A", quantity: 2 },
      { lotNumber: "LOT-B", quantity: 1.5 },
    ]);
  });
});
