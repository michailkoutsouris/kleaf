import { describe, expect, it } from "vitest";

import { chooseOnly, removeKeepingChoice } from "./single-choice";

const rows = () => [
  { name: "a", primary: true },
  { name: "b", primary: false },
  { name: "c", primary: false },
];

describe("single choice", () => {
  it("moves the flag to one row and leaves the old rows untouched", () => {
    const before = rows();
    const after = chooseOnly(before, 2, "primary");
    expect(after.map((row) => row.primary)).toEqual([false, false, true]);
    expect(before[0].primary).toBe(true);
  });

  it("hands the flag to the first row when its holder goes", () => {
    expect(removeKeepingChoice(rows(), 0, "primary")).toEqual([
      { name: "b", primary: true },
      { name: "c", primary: false },
    ]);
  });

  it("leaves the flag where it is when another row goes", () => {
    expect(removeKeepingChoice(rows(), 1, "primary").map((row) => row.primary)).toEqual([true, false]);
    expect(removeKeepingChoice([{ primary: true }], 0, "primary")).toEqual([]);
  });
});
