import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { darkBackgroundHex } from "./shell-chrome";

describe("shell chrome", () => {
  it("reads the dark theme's background from index.css as #rrggbb", () => {
    expect(darkBackgroundHex(readFileSync("src/index.css", "utf8"))).toMatch(/^#[0-9a-f]{6}$/);
    expect(darkBackgroundHex(".dark { --background: 0 0% 100%; }")).toBe("#ffffff");
    expect(darkBackgroundHex(".dark { --background: 0 100% 50%; }")).toBe("#ff0000");
  });
});
