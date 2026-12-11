import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { darkBackgroundHex, TRAFFIC_LIGHT_POSITION } from "./shell-chrome";

describe("shell chrome", () => {
  it("centres the traffic lights in the 48px top bar, 16px in", () => {
    expect(TRAFFIC_LIGHT_POSITION).toEqual({ x: 16, y: 17 });
  });

  it("reads the dark theme's background from index.css as #rrggbb", () => {
    expect(darkBackgroundHex(readFileSync("src/index.css", "utf8"))).toBe("#08090a");
    expect(darkBackgroundHex(".dark { --background: 0 0% 100%; }")).toBe("#ffffff");
    expect(darkBackgroundHex(".dark { --background: 0 100% 50%; }")).toBe("#ff0000");
  });
});
