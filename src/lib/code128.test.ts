import { BitArray, Code128Reader } from "@zxing/library";
import { describe, expect, it } from "vitest";

import { code128 } from "./code128";

/** The code a scanner reads in `widths`, with `quiet` clear modules on each side. */
const read = (widths: number[], quiet = 10) => {
  const row = new BitArray(widths.reduce((sum, width) => sum + width, 2 * quiet));
  let x = quiet;
  widths.forEach((width, at) => {
    for (let end = x + width; x < end; x += 1) if (at % 2 === 0) row.set(x);
  });
  return new Code128Reader().decodeRow(0, row).getText();
};

describe("code128", () => {
  it("draws the well-known example, whose check symbol is 88", () => {
    const letters = ["311321", "142112", "241211", "142112", "111242", "112214", "141221", "142112", "121124"];
    expect(code128("Wikipedia")!.join("")).toBe(["211214", ...letters, "421211", "2331112"].join(""));
  });

  it.each([
    ["an even number", "123456789012"],
    ["an EAN-13", "5201234567890"],
    ["an EAN-8", "96385074"],
    ["two digits", "42"],
    ["one digit", "7"],
    ["leading zeros", "000036000291452"],
    ["letters and digits", "BOLT-8/2026 a"],
    ["a number inside letters", "AB123456CD12345"],
    ["every sign", " !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"],
    ["every letter", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"],
  ])("draws %s that a scanner reads back as it was", (_, text) => {
    expect(read(code128(text)!)).toBe(text);
  });

  // Each value once: 00 to 99 as pairs of digits, so no pattern of the table is wrong.
  it("draws every pair of digits right", () => {
    for (let pair = 0; pair < 100; pair += 1) {
      const text = `12${String(pair).padStart(2, "0")}`;
      expect(read(code128(text)!)).toBe(text);
    }
  });

  it("packs two digits in a symbol: 12 take start, six, check and stop", () => {
    expect(code128("212345678901")!.reduce((sum, width) => sum + width, 0)).toBe(11 * 8 + 13);
  });

  it("refuses what it has no symbols for", () => {
    for (const text of ["", "ΚΩΔ-1", "café", "a\tb", "12٣4"]) expect(code128(text)).toBeNull();
  });
});
